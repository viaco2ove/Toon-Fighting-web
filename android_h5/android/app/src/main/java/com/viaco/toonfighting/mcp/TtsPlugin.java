package com.viaco.toonfighting.mcp;

import android.content.Context;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 系统 TTS 桥（Capacitor 插件，name="Tts"）。
 *
 * <p><b>为什么需要</b>：Android WebView 不支持 Web Speech 合成 API
 * （Chromium issue 40417848；PLU110 实测 {@code window.speechSynthesis === undefined}），
 * 设置里「文字+语音朗读」在 APK 上一直没声。这个插件把 Android 的
 * {@link TextToSpeech}（系统 TTS 引擎）挂给 JS：
 *
 * <pre>
 * const Tts = window.Capacitor.Plugins.Tts;
 * await Tts.status();                       // { available, engine, error? }
 * await Tts.speak({ text, lang, rate });    // 读完才 resolve；失败 reject
 * await Tts.stop();
 * </pre>
 *
 * <p><b>引擎选择</b>：先按系统默认构造；onInit 失败时按已装引擎列表逐个重试一轮
 * ——用户机器可能从未在设置里选过默认 TTS 引擎（PLU110 实测
 * {@code tts_default_synth=null}，但装有 com.oplus.ttsaccessibilityengine）。
 *
 * <p><b>线程</b>：Capacitor 插件方法跑在桥线程池；TextToSpeech 的构造与 speak
 * 都可跨线程，onInit/onDone 回调来自引擎 binder 线程，{@code finish()} 直接
 * resolve PluginCall（Capacitor 内部会切回桥线程）。
 *
 * <p><b>Manifest</b>：targetSdk≥30 必须在 AndroidManifest 的 &lt;queries&gt; 里声明
 * {@code android.intent.action.TTS_SERVICE}，否则绑定不到任何引擎（安卓文档要求）。
 */
@CapacitorPlugin(name = "Tts")
public class TtsPlugin extends Plugin {

    private static final String TAG = "TtsPlugin";

    private TextToSpeech tts;
    private volatile boolean ready = false;
    private volatile String engine = "";
    private volatile CountDownLatch latch = new CountDownLatch(1);
    /** 已试过的引擎包名（""=系统默认）。保证失败重试不撞同一个。 */
    private final Set<String> tried = new HashSet<>();
    private final AtomicInteger seq = new AtomicInteger(0);
    /** 当前朗读的 call（前端 speakLines 已串行，一次只有一条） */
    private PluginCall speakCall;

    /** 初始化（换引擎重试时先 release）。enginePkg=null=系统默认引擎。 */
    private synchronized void init(final String enginePkg) {
        release();
        latch = new CountDownLatch(1);
        tried.add(enginePkg == null ? "" : enginePkg);
        final boolean allowRetry = enginePkg == null;
        Context ctx = getContext();
        tts = enginePkg == null
                ? new TextToSpeech(ctx, onInit(allowRetry))
                : new TextToSpeech(ctx, onInit(allowRetry), enginePkg);
    }

    private TextToSpeech.OnInitListener onInit(final boolean allowRetry) {
        return new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                if (status == TextToSpeech.SUCCESS) {
                    ready = true;
                    try { engine = tts.getDefaultEngine(); } catch (Exception e) { engine = ""; }
                    try {
                        tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                        tts.setSpeechRate(1.1f);
                    } catch (Exception ignored) { /* 语言不可用时 speak 仍可能读出来 */ }
                    try {
                        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override
                            public void onStart(String utteranceId) { }
                            @Override
                            public void onDone(String utteranceId) { finish(null); }
                            @Override
                            public void onError(String utteranceId) { finish("语音合成失败"); }
                            @Override
                            public void onStop(String utteranceId, boolean interrupted) { finish(null); }
                        });
                    } catch (Exception ignored) { /* 旧引擎没有监听器也能读 */ }
                    Log.i(TAG, "TTS 就绪 engine=" + engine);
                } else {
                    ready = false;
                    Log.w(TAG, "TTS 初始化失败 status=" + status
                            + (allowRetry ? "，尝试下一个引擎" : "（重试档）"));
                    if (allowRetry) {
                        String next = nextEngine();
                        if (next != null) { init(next); return; }   // 新 onInit 负责 countDown
                    }
                }
                latch.countDown();
            }
        };
    }

    /** 找一个还没试过的已装 TTS 引擎包名；没有回 null。 */
    private synchronized String nextEngine() {
        try {
            if (tts == null) return null;
            for (TextToSpeech.EngineInfo e : tts.getEngines()) {
                // EngineInfo 只有公有字段 name（无 getName()，安卓文档核实）
                String name = e == null ? "" : e.name;
                if (name != null && !name.isEmpty() && !tried.contains(name)) return name;
            }
        } catch (Exception ignored) { /* 引擎列表拿不到 */ }
        return null;
    }

    /** 等初始化完成（首次调用时启动）。 */
    private synchronized boolean ensure(long ms) {
        if (tts == null) init(null);
        try { latch.await(ms, TimeUnit.MILLISECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return ready;
    }

    private synchronized void release() {
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Exception ignored) { }
        tts = null;
        ready = false;
    }

    /** resolve/reject 挂着的 speak call（幂等：只处理一次）。 */
    private void finish(String err) {
        PluginCall c = speakCall;
        speakCall = null;
        if (c == null) return;
        if (err == null) c.resolve(new JSObject());
        else c.reject(err);
    }

    // ------------------------------------------------------------ JS 接口

    @PluginMethod
    public void status(PluginCall call) {
        JSObject o = new JSObject();
        if (!ensure(3500) && tts != null) {
            // 系统默认引擎失败：把已装引擎也试一轮（status 是设置页/探针主动探测，值得多等）
            String next = nextEngine();
            if (next != null) {
                init(next);
                ensure(2500);
            }
        }
        o.put("available", ready);
        o.put("engine", engine);
        if (!ready) o.put("error", "没有可用的 TTS 引擎（系统未装/未启用语音合成）");
        call.resolve(o);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("缺 text");
            return;
        }
        if (!ensure(3500)) {
            call.reject("TTS 引擎不可用");
            return;
        }
        String lang = call.getString("lang", "zh-CN");
        try {
            Locale loc;
            if (lang != null && lang.contains("-")) {
                String[] p = lang.split("-");
                loc = new Locale(p[0], p[1]);
            } else {
                loc = new Locale(lang == null || lang.isEmpty() ? "zh" : lang);
            }
            int r = tts.setLanguage(loc);
            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.CHINA);
            }
        } catch (Exception ignored) { /* 语言设置失败按引擎默认读 */ }
        Float rate = call.getFloat("rate");
        if (rate != null && rate > 0) {
            try { tts.setSpeechRate(rate); } catch (Exception ignored) { }
        }
        String id = "tf-" + seq.incrementAndGet();
        speakCall = call;
        int r;
        try {
            r = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
        } catch (Exception e) {
            speakCall = null;
            call.reject("speak 异常：" + e.getMessage());
            return;
        }
        if (r != TextToSpeech.SUCCESS) {
            speakCall = null;
            call.reject("speak 入队失败 code=" + r);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try { if (tts != null) tts.stop(); } catch (Exception ignored) { }
        finish(null);   // 挂着的 speak 视为正常结束（onStop 回调也会到，幂等）
        if (call != null) call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        release();
        super.handleOnDestroy();
    }
}
