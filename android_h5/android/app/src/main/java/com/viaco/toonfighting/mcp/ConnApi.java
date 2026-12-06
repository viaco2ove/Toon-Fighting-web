package com.viaco.toonfighting.mcp;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 手机上的 /api/conn/* —— APK 内 webview 的故事联动接口。
 *
 * <p><b>为什么需要</b>：APK 里没有 Node 服务端。webview 的故事绑定
 * （选会话 → 拉角色 → 写 tf_fight_bind）走的全是 /api/conn/*，
 * 手机上必须有人应答。这里用 {@link McpConfig} 里的 backendUrl + token
 * 直连后端（不经 PC 的 serve.cjs）。
 *
 * <p>后端契约（与 serve.cjs 的 bf/bfAuth 一致）：
 * <ul>
 *   <li>统一响应 {@code {code, data, message}} → 取 data；无 data 透传</li>
 *   <li>鉴权：{@code Authorization: Bearer <token>}</li>
 *   <li>GET /other/version、POST /game/listSession {limit}、
 *       POST /game/getSessionMeta {sessionId}、POST /game/getWorld {worldId}、
 *       POST /plugin/data {sessionId, pluginId, op, dataKey, value}、
 *       POST /other/login {username, password} → {token}</li>
 * </ul>
 *
 * <p>token 来源：设置页「MCP 服务」里的账号登录（或 MCP set_config 工具）。
 * 与 serve.cjs 的差异：没有 cookie 会话 —— token 存本进程（McpConfig），
 * 手机上页面与原生服务本就同进程。
 */
public class ConnApi {

    private static final String TAG = "ConnApi";

    private static final String PLUGIN_ID = "com.viaco.toon-fighting";

    private final McpConfig config;
    private final McpExecutor executor;
    private final Object tokenLock = new Object();

    // 会话列表 60s 缓存（与 serve.cjs 同口径）
    private volatile String sessionsCache = null;
    private volatile long sessionsCacheAt = 0;
    private static final long SESSIONS_TTL = 60_000;

    public ConnApi(McpConfig config, McpExecutor executor) {
        this.config = config;
        this.executor = executor;
    }

    /** 处理一个 /api/conn 请求；不属于这里的返回 null。 */
    public McpHttpServer.Response handle(McpHttpServer.Request req) {
        String path = req.path;
        if (!path.startsWith("/api/conn/")) return null;
        try {
            if (path.equals("/api/conn/status")) return status();
            if (path.equals("/api/conn/sessions")) return sessions();
            String m;
            if ((m = match(path, "/api/conn/sessions/", "/roles")) != null) return roles(m);
            if ((m = match(path, "/api/conn/sessions/", "/messages")) != null) return notSupported("messages");
            if (path.startsWith("/api/conn/session-data/")) return sessionData(req);
            if (path.equals("/api/conn/login")) return login(req);
            if (path.equals("/api/conn/register")) return login(req);
            // 通用 LLM 通道（发言 agent 用）：提示词在前端构造，这里只透传给后端 plugin-llm
            if (path.equals("/api/conn/agent/chat")) return agentChat(req);
            // 后端语音合成（backend 档）：按角色音色调 /game/streamvoice → 取回音频字节
            if (path.equals("/api/conn/agent/tts")) return agentTts(req);
            if (path.startsWith("/api/conn/agent/")) return notSupported("agent");
            if (path.equals("/api/conn/story")) {
                JSONObject o = new JSONObject();
                o.put("ok", false);
                o.put("error", "手机版没有 --story 预设；资产集与故事由 MCP / 主界面选择");
                return McpHttpServer.Response.json(o.toString());
            }
            return null;
        } catch (Exception e) {
            Log.e(TAG, "conn API 失败 " + path, e);
            return err(e);
        }
    }

    private static String match(String path, String prefix, String suffix) {
        if (!path.startsWith(prefix) || !path.endsWith(suffix)) return null;
        String mid = path.substring(prefix.length(), path.length() - suffix.length());
        if (mid.isEmpty() || mid.contains("/")) return null;
        return McpHttpServer.urlDecode(mid);
    }

    // ------------------------------------------------------------ status

    private McpHttpServer.Response status() throws Exception {
        String version = "";
        try {
            JSONObject v = bf("/other/version", null, false, "GET");
            version = v == null ? "" : v.optString("version", "");
        } catch (Exception ignored) { /* 后端未起 */ }
        boolean connected = false;
        int sessions = 0;
        if (!version.isEmpty()) {
            try {
                JSONObject s = bf("/game/listSession", new JSONObject("{\"limit\":100}"), true, "POST");
                if (s != null) {
                    JSONArray arr = s.optJSONArray("list");
                    if (arr != null) sessions = arr.length();
                    else if (s.has("total")) sessions = s.optInt("total", 0);
                    else sessions = 0;
                }
                connected = true;
            } catch (Exception e) {
                Log.w(TAG, "listSession 探测失败：" + e.getMessage());
            }
        }
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("connected", connected);
        o.put("backendVersion", version);
        o.put("sessions", sessions);
        // 带回实际使用的后端地址：前端把它显示在报错里，避免「输入框是 A、
        // 实际连的是 B」时无从排查（2026-11-27 实踩）
        String u = config.getBackendUrl();
        o.put("backendUrl", u == null ? JSONObject.NULL : u);
        String name = tokenUserName();
        o.put("user", name == null ? JSONObject.NULL : new JSONObject().put("name", name));
        o.put("viaSession", false);
        return McpHttpServer.Response.json(o.toString());
    }

    // ------------------------------------------------------------ sessions

    private McpHttpServer.Response sessions() throws Exception {
        long now = System.currentTimeMillis();
        if (sessionsCache != null && now - sessionsCacheAt < SESSIONS_TTL) {
            return McpHttpServer.Response.json(sessionsCache);
        }
        JSONObject s = bf("/game/listSession", new JSONObject("{\"limit\":100}"), true, "POST");
        JSONArray list = s == null ? new JSONArray() : s.optJSONArray("list");
        if (list == null && s != null) {
            // 后端可能直接回数组形态 —— bf 解不出数组时兜底空表
            list = new JSONArray();
        }
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("sessions", list);
        sessionsCache = o.toString();
        sessionsCacheAt = now;
        return McpHttpServer.Response.json(sessionsCache);
    }

    /** 会话列表（带 60s 缓存；bind_story_session 校验会话存在 + 取故事名用）。 */
    public org.json.JSONArray sessionList() throws Exception {
        if (sessionsCache == null || System.currentTimeMillis() - sessionsCacheAt >= SESSIONS_TTL) {
            sessions();
        }
        JSONObject o = new JSONObject(sessionsCache == null ? "{}" : sessionsCache);
        org.json.JSONArray a = o.optJSONArray("sessions");
        return a == null ? new org.json.JSONArray() : a;
    }

    /** 会话元数据（getSessionMeta）—— bind 取 worldId 用。bf 失败抛异常，调用方自己兜。 */
    public JSONObject sessionMeta(String sid) throws Exception {
        return bf("/game/getSessionMeta", new JSONObject().put("sessionId", sid), true, "POST");
    }

    /** 写会话插件数据（op=set）。bf 失败抛异常，调用方自己兜。 */
    public JSONObject putSessionData(String sid, String key, Object value) throws Exception {
        return bf("/plugin/data", new JSONObject()
                .put("sessionId", sid)
                .put("pluginId", PLUGIN_ID)
                .put("op", "set")
                .put("dataKey", key)
                .put("value", value), true, "POST");
    }

    // ------------------------------------------------------------ roles

    private McpHttpServer.Response roles(String sid) throws Exception {
        try {
            JSONObject meta = bf("/game/getSessionMeta", new JSONObject().put("sessionId", sid), true, "POST");
            long worldId = meta == null ? 0 : meta.optLong("worldId", 0);
            String worldName = meta != null && meta.optJSONObject("world") != null
                    ? meta.optJSONObject("world").optString("name", "") : "";
            if (worldId == 0) {
                JSONObject o = new JSONObject();
                o.put("ok", true);
                o.put("roles", new JSONArray());
                o.put("worldId", 0);
                o.put("worldName", worldName);
                o.put("note", "这个会话没有关联故事");
                return McpHttpServer.Response.json(o.toString());
            }
            JSONObject world = bf("/game/getWorld", new JSONObject().put("worldId", worldId), true, "POST");
            JSONObject settings = world == null ? new JSONObject() : world.optJSONObject("settings");
            JSONArray roles = settings == null ? new JSONArray() : settings.optJSONArray("roles");
            if (roles == null) roles = new JSONArray();
            // 主角单独存在 world.playerRole，不在 settings.roles —— 与 serve.cjs 同口径合并
            JSONObject playerRole = world == null ? null : world.optJSONObject("playerRole");
            JSONArray merged = new JSONArray();
            int playerIdx = -1;
            if (playerRole != null && !playerRole.optString("name", "").isEmpty()) {
                for (int i = 0; i < roles.length(); i++) {
                    JSONObject r = roles.optJSONObject(i);
                    if (r != null && r.optString("name", "").equals(playerRole.optString("name", ""))) {
                        playerIdx = i;
                        break;
                    }
                }
                JSONObject pr = new JSONObject(playerRole.toString());
                if (playerIdx >= 0) {
                    JSONObject base = roles.optJSONObject(playerIdx);
                    JSONObject m2 = new JSONObject(base == null ? "{}" : base.toString());
                    java.util.Iterator<String> it = pr.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        Object v = pr.get(k);
                        // ★ 空值不覆盖：playerRole 里的空 voice 字段会把 base 的有效音色冲掉
                        if (v == null || JSONObject.NULL.equals(v)) continue;
                        if (v instanceof String && ((String) v).isEmpty()) continue;
                        m2.put(k, v);
                    }
                    merged.put(m2);
                } else {
                    merged.put(pr);
                }
            }
            for (int i = 0; i < roles.length(); i++) {
                if (i == playerIdx) continue;
                JSONObject r = roles.optJSONObject(i);
                if (r != null) merged.put(r);
            }
            JSONArray out = new JSONArray();
            for (int i = 0; i < merged.length(); i++) {
                JSONObject r = merged.optJSONObject(i);
                if (r != null) out.put(normalizeRole(r));
            }
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("worldId", worldId);
            o.put("worldName", world == null ? worldName : world.optString("name", worldName));
            o.put("intro", world == null ? "" : world.optString("intro", ""));
            o.put("roles", out);
            return McpHttpServer.Response.json(o.toString());
        } catch (Exception e) {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", e.getMessage() == null ? "取角色列表失败" : e.getMessage());
            return McpHttpServer.Response.json(o.toString());
        }
    }

    /** 与 serve.cjs 的 normalizeRole 同口径（裁剪到前端用的字段）。 */
    private static JSONObject normalizeRole(JSONObject r) throws Exception {
        JSONObject card = new JSONObject();
        String cardJson = r.optString("parameterCardJson", "");
        if (cardJson != null && !cardJson.isEmpty()) {
            try {
                Object c = new org.json.JSONTokener(cardJson).nextValue();
                if (c instanceof JSONObject) card = (JSONObject) c;
            } catch (Exception ignored) { /* 卡片 JSON 坏了按空处理 */ }
        }
        // ★ 2026-12-06：user 类型角色的配置名在 parameterCardJson.name（「林羽」），
        //   角色表里的 name 是通用占位（「用户」）。名字口径必须统一成配置名，
        //   否则前端按名字匹配音色（storyRoles.find(name)）对不上 → 主角永远没音色。
        String name = firstNonEmpty(card.optString("name", ""), r.optString("name", "")).trim();
        JSONObject o = new JSONObject();
        o.put("id", r.optString("id", name).trim());
        o.put("name", name);
        String rt = r.optString("roleType", "npc").trim();
        o.put("roleType", rt.isEmpty() ? "npc" : rt);
        o.put("description", cut(r.optString("description", ""), 400));
        String av = firstNonEmpty(r.optString("avatarPath", ""), card.optString("avatarPath", "")).trim();
        o.put("avatarPath", av);
        String ab = firstNonEmpty(r.optString("avatarBgPath", ""), card.optString("avatarBgPath", "")).trim();
        o.put("avatarBgPath", ab);
        String prof = firstNonEmpty(card.optString("profession", ""), r.optString("profession", "")).trim();
        o.put("profession", prof);
        o.put("level", card.optInt("level", r.optInt("level", 0)));
        o.put("hp", card.optInt("hp", r.optInt("hp", 0)));
        JSONArray skills = card.optJSONArray("skills");
        JSONArray sk = new JSONArray();
        if (skills != null) {
            for (int i = 0; i < skills.length() && i < 12; i++) sk.put(skills.get(i));
        }
        o.put("skills", sk);
        o.put("sample", cut(r.optString("sample", ""), 200));
        // 音色配置（★与 serve.cjs normalizeRole 同口径，2026-12-06 补：之前漏裁导致手机上
        // 「文字+后端语音」永远报「没配置音色」——后端数据明明有 voiceMode/voiceReferenceAudioPath）。
        // mode 与后端 VoiceMode 枚举同口径：text|clone|mix|prompt_voice
        JSONObject voice = new JSONObject();
        voice.put("mode", r.optString("voiceMode", "").trim());
        voice.put("presetId", r.optString("voicePresetId", "").trim());
        voice.put("referenceAudioPath", r.optString("voiceReferenceAudioPath", "").trim());
        voice.put("referenceText", r.optString("voiceReferenceText", "").trim());
        voice.put("promptText", r.optString("voicePromptText", "").trim());
        JSONArray mvIn = r.optJSONArray("voiceMixVoices");
        JSONArray mv = new JSONArray();
        if (mvIn != null) {
            for (int i = 0; i < mvIn.length() && i < 6; i++) mv.put(mvIn.get(i));
        }
        voice.put("mixVoices", mv);
        o.put("voice", voice);
        return o;
    }

    private static String firstNonEmpty(String a, String b) {
        return (a != null && !a.isEmpty()) ? a : (b == null ? "" : b);
    }

    private static String cut(String s, int n) {
        if (s == null) return "";
        return s.length() > n ? s.substring(0, n) : s;
    }

    // ------------------------------------------------------------ session-data

    private McpHttpServer.Response sessionData(McpHttpServer.Request req) throws Exception {
        // /api/conn/session-data/<sid>/<key>
        String rest = req.path.substring("/api/conn/session-data/".length());
        int slash = rest.indexOf('/');
        if (slash < 0) return err(new Exception("缺 key"));
        String sid = McpHttpServer.urlDecode(rest.substring(0, slash));
        String key = McpHttpServer.urlDecode(rest.substring(slash + 1));
        if ("GET".equals(req.method)) {
            JSONObject r = bf("/plugin/data", new JSONObject()
                    .put("sessionId", sid)
                    .put("pluginId", PLUGIN_ID)
                    .put("op", "get")
                    .put("dataKey", key), true, "POST");
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("key", key);
            o.put("value", r == null || !r.has("value") ? JSONObject.NULL : r.get("value"));
            o.put("updatedAt", r == null ? 0 : r.optLong("updatedAt", 0));
            return McpHttpServer.Response.json(o.toString());
        }
        if ("PUT".equals(req.method)) {
            JSONObject body = new JSONObject(req.body == null || req.body.isEmpty() ? "{}" : req.body);
            JSONObject r = bf("/plugin/data", new JSONObject()
                    .put("sessionId", sid)
                    .put("pluginId", PLUGIN_ID)
                    .put("op", "set")
                    .put("dataKey", key)
                    .put("value", body.opt("value")), true, "POST");
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("value", r == null || !r.has("value") ? JSONObject.NULL : r.get("value"));
            return McpHttpServer.Response.json(o.toString());
        }
        return null;
    }

    // ------------------------------------------------------------ login / register

    private McpHttpServer.Response login(McpHttpServer.Request req) throws Exception {
        JSONObject body = new JSONObject(req.body == null || req.body.isEmpty() ? "{}" : req.body);
        String username = body.optString("username", "").trim();
        String password = body.optString("password", "");
        if (username.isEmpty() || password.isEmpty()) {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", "请填写账号与密码");
            return McpHttpServer.Response.json(o.toString());
        }
        JSONObject r = bf("/other/login", new JSONObject()
                .put("username", username)
                .put("password", password), false, "POST");
        String token = r == null ? "" : r.optString("token", "");
        token = token.replaceFirst("(?i)^Bearer\\s+", "");
        if (token.isEmpty()) {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", "后端没有返回 token");
            return McpHttpServer.Response.json(o.toString());
        }
        synchronized (tokenLock) {
            config.setToken(token);
            config.setUser(username);
            config.setPassword(password);
        }
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("user", new JSONObject().put("name", r.optString("name", username)));
        return McpHttpServer.Response.json(o.toString());
    }

    // ------------------------------------------------------------ agent/chat

    /**
     * 发言 agent 的通用 LLM 通道：把前端的 systemPrompt + userPrompt 透传给后端
     * plugin-llm（POST /plugin/agentRun），与 serve.cjs 的 /api/conn/agent/chat 同契约。
     * 提示词的单一源在 webapp/src/composables/speechPrompts.js —— 改台词风格不用动 Java。
     * 生成要等模型：读超时放宽到 45s（默认 20s 会掐掉慢生成；前端 15~25s 先超时跳过）。
     */
    private McpHttpServer.Response agentChat(McpHttpServer.Request req) throws Exception {
        JSONObject body = new JSONObject(req.body == null || req.body.isEmpty() ? "{}" : req.body);
        String systemPrompt = body.optString("systemPrompt", "").trim();
        String userPrompt = body.optString("userPrompt", "").trim();
        String aiConfigKey = body.optString("aiConfigKey", "storyMiniGameModel");
        if (systemPrompt.isEmpty()) {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", "systemPrompt 必填（后端 plugin-llm 通道要求）");
            return McpHttpServer.Response.json(o.toString());
        }
        if (userPrompt.isEmpty()) {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", "userPrompt 为空");
            return McpHttpServer.Response.json(o.toString());
        }
        try {
            JSONObject r = bf("/plugin/agentRun", new JSONObject()
                    .put("agentName", "plugin-llm")
                    .put("aiConfigKey", aiConfigKey)
                    .put("input", new JSONObject()
                            .put("systemPrompt", systemPrompt)
                            .put("userPrompt", userPrompt)), true, "POST", 45000);
            if (r != null && r.has("ok") && !r.optBoolean("ok", true)) {
                JSONObject o = new JSONObject();
                o.put("ok", false);
                o.put("error", r.optString("error", "模型调用失败"));
                return McpHttpServer.Response.json(o.toString());
            }
            JSONObject out = r == null ? null : r.optJSONObject("output");
            String text = out == null ? "" : out.optString("text", out.optString("content", "")).trim();
            JSONObject o = new JSONObject();
            if (text.isEmpty()) {
                o.put("ok", false);
                o.put("error", r == null ? "后端没有响应" : r.optString("error", "模型返回为空"));
            } else {
                o.put("ok", true);
                o.put("text", cut(text, 400));
            }
            return McpHttpServer.Response.json(o.toString());
        } catch (Exception e) {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", e.getMessage() == null ? String.valueOf(e) : e.getMessage());
            return McpHttpServer.Response.json(o.toString());
        }
    }

    // ------------------------------------------------------------ agent/tts（后端按角色音色合成）

    /** TTS 内存缓存（同台词+音色+语速不重复合成；LRU 64 条，与 serve.cjs 的 TTS_CACHE 同口径） */
    private static final java.util.LinkedHashMap<String, CachedAudio> TTS_CACHE =
            new java.util.LinkedHashMap<>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(java.util.Map.Entry<String, CachedAudio> e) {
                    return size() > 64;
                }
            };

    private static final class CachedAudio {
        final byte[] bytes;
        final String ct;
        CachedAudio(byte[] b, String c) { bytes = b; ct = c; }
    }

    /**
     * 后端语音合成（backend 档朗读）：voice{mode,presetId,referenceAudioPath,referenceText,
     * promptText,mixVoices} → POST /game/streamvoice → 拿 audioUrl → 取回音频字节。
     * 与 serve.cjs 的 /api/conn/agent/tts 同契约：成功回 audio/* 字节，失败回 {ok:false,error}。
     * 合成要等模型：streamvoice 读超时放宽到 90s（前端 Audio/探针等得起，测试按钮会显示等待秒数）。
     */
    private McpHttpServer.Response agentTts(McpHttpServer.Request req) throws Exception {
        JSONObject input;
        try {
            input = new JSONObject(req.body == null || req.body.isEmpty() ? "{}" : req.body);
        } catch (Exception e) {
            return ttsErr("body 需为 JSON");
        }
        String text = input.optString("text", "").trim();
        if (text.length() > 300) text = text.substring(0, 300);
        if (text.isEmpty()) return ttsErr("缺 text");
        JSONObject v = input.optJSONObject("voice");
        if (v == null) v = new JSONObject();
        String mode0 = v.optString("mode", "text").trim();
        if (!mode0.equals("clone") && !mode0.equals("mix") && !mode0.equals("prompt_voice") && !mode0.equals("text")) mode0 = "text";
        // ★ 2026-12-06 后端实测：mode=text + voicePresetId（story_std_male 之类）后端一律 400
        //   「Param Incorrect」；只有带 referenceAudioPath 的 clone 能合成成功。
        //   后端存的 voiceMode 常与实际可用形态对不上（林羽/许飞 mode=text 却带参考音频）
        //   → 有参考音频一律走 clone。
        String refPath0 = v.optString("referenceAudioPath", "").trim();
        String mode = refPath0.isEmpty() ? mode0 : "clone";
        double speed = input.optDouble("speed", 1.1);
        if (speed <= 0) speed = 1.1;
        if (speed > 2) speed = 2;
        String voiceKey = mode.equals("clone") ? v.optString("referenceAudioPath", "").trim()
                : mode.equals("mix") ? (v.optJSONArray("mixVoices") == null ? "[]" : v.optJSONArray("mixVoices").toString())
                : mode.equals("prompt_voice") ? v.optString("promptText", "").trim()
                : v.optString("presetId", "").trim();
        String key = mode + "|" + voiceKey + "|" + speed + "|" + text;
        synchronized (TTS_CACHE) {
            CachedAudio hit = TTS_CACHE.get(key);
            if (hit != null) return audioResponse(hit);
        }
        JSONObject b = new JSONObject();
        b.put("text", text).put("mode", mode).put("speed", speed).put("use_cache", true);
        if (mode.equals("clone")) {
            String rp = v.optString("referenceAudioPath", "").trim();
            if (rp.isEmpty()) return ttsErr("该角色没有配置克隆参考音频");
            b.put("referenceAudioPath", rp);
            String rt = v.optString("referenceText", "").trim();
            if (!rt.isEmpty()) b.put("referenceText", rt);
        } else if (mode.equals("text")) {
            String pid = v.optString("presetId", "").trim();
            if (pid.isEmpty()) return ttsErr("该角色没有配置预设音色");
            b.put("voiceId", pid);
        } else if (mode.equals("mix")) {
            JSONArray mvIn = v.optJSONArray("mixVoices");
            JSONArray mv = new JSONArray();
            if (mvIn != null) {
                for (int i = 0; i < mvIn.length() && i < 6; i++) {
                    JSONObject m = mvIn.optJSONObject(i);
                    if (m == null) continue;
                    String vid = m.optString("voiceId", "").trim();
                    if (vid.isEmpty()) continue;
                    JSONObject mm = new JSONObject().put("voiceId", vid);
                    if (m.has("weight")) mm.put("weight", m.optDouble("weight"));
                    mv.put(mm);
                }
            }
            if (mv.length() == 0) return ttsErr("该角色没有配置混音音色");
            b.put("mixVoices", mv);
        } else {
            String pt = v.optString("promptText", "").trim();
            if (pt.isEmpty()) return ttsErr("该角色没有配置音色提示词");
            b.put("promptText", pt);
        }
        JSONObject r;
        try {
            r = bf("/game/streamvoice", b, true, "POST", 90000);
        } catch (Exception e) {
            return ttsErr(e.getMessage() == null ? "语音合成失败" : e.getMessage());
        }
        String audioUrl = r == null ? "" : r.optString("audioUrl", "").trim();
        if (audioUrl.isEmpty()) {
            String msg = r == null ? "" : r.optString("message", r.optString("error", ""));
            return ttsErr(msg.isEmpty() ? "后端没有返回音频地址" : msg);
        }
        // audioProxy 地址自带 token 参数，直接取流（60s）
        byte[] ab;
        String ct;
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(audioUrl).openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(60000);
            int code = conn.getResponseCode();
            if (code >= 400) return ttsErr("音频代理返回 " + code);
            java.io.InputStream in = conn.getInputStream();
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            in.close();
            ab = bos.toByteArray();
            String c = conn.getContentType();
            ct = (c == null || c.isEmpty()) ? "audio/wav" : c.split(";")[0].trim();
        } catch (Exception e) {
            return ttsErr("音频拉取失败：" + (e.getMessage() == null ? e : e.getMessage()));
        }
        if (ab.length < 512) return ttsErr("音频内容异常（" + ab.length + "B）");
        CachedAudio ca = new CachedAudio(ab, ct);
        synchronized (TTS_CACHE) { TTS_CACHE.put(key, ca); }
        return audioResponse(ca);
    }

    private static McpHttpServer.Response audioResponse(CachedAudio ca) {
        McpHttpServer.Response r = new McpHttpServer.Response();
        r.contentType = ca.ct;
        r.body = ca.bytes;
        return r;
    }

    private static McpHttpServer.Response ttsErr(String msg) throws Exception {
        JSONObject o = new JSONObject();
        o.put("ok", false);
        o.put("error", msg == null ? "语音合成失败" : msg);
        return McpHttpServer.Response.json(o.toString());
    }

    // ------------------------------------------------------------ 后端调用

    /**
     * 调后端（{code,data,message} 解包 + Bearer 鉴权），等价 serve.cjs 的 bf()。
     */
    private JSONObject bf(String pathname, JSONObject body, boolean auth, String method) throws Exception {
        return bf(pathname, body, auth, method, 20000);
    }

    /** 带读超时的版本（LLM 生成类调用要放宽）。 */
    private JSONObject bf(String pathname, JSONObject body, boolean auth, String method, int readTimeoutMs) throws Exception {
        String base = config.getBackendUrl();
        if (base == null || base.trim().isEmpty()) throw new Exception("未配置后端地址（设置 → MCP 服务）");
        String b = base.trim();
        while (b.endsWith("/")) b = b.substring(0, b.length() - 1);
        HttpURLConnection conn = (HttpURLConnection) new URL(b + pathname).openConnection();
        conn.setRequestMethod(method);
        // 连接超时 5s：必须短于 webview 侧 fetch 的 AbortSignal（原生 15s），
        // 否则 JS 先报笼统的「signal timed out」，Java 侧精确的
        // refused / connect timed out 就传不回界面了
        conn.setConnectTimeout(5000);
        conn.setReadTimeout(readTimeoutMs);
        conn.setRequestProperty("Accept", "application/json");
        if (auth) {
            String token = config.getToken();
            if (token == null || token.isEmpty()) throw new Exception("未登录（设置 → MCP 服务 → 账号登录）");
            conn.setRequestProperty("Authorization", "Bearer " + token);
        }
        if (body != null) {
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setDoOutput(true);
            OutputStream os = conn.getOutputStream();
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            os.close();
        }
        int code = conn.getResponseCode();
        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        String text = McpExecutor.readAll(in);
        if (code == 401) throw new Exception("登录已过期，请重新登录");
        if (code >= 400) throw new Exception("HTTP " + code + ": " + cut(text, 160));
        JSONObject j;
        try {
            j = new JSONObject(text);
        } catch (Exception e) {
            throw new Exception("后端返回不是 JSON：" + cut(text, 160));
        }
        // {code, data, message} → data；无 data 透传
        if (j.has("data") && !j.isNull("data")) {
            Object d = j.get("data");
            if (d instanceof JSONObject) return (JSONObject) d;
            if (d instanceof JSONArray) {
                // 数组形态包一层，调用方按 optJSONArray("list") 读不到时走空表
                return new JSONObject().put("list", d);
            }
        }
        return j;
    }

    /** 从 token 的 JWT payload 里解出用户名（与 serve.cjs 的 tokenUser 同口径）。 */
    private String tokenUserName() {
        String token = config.getToken();
        if (token == null || token.isEmpty()) return null;
        try {
            String[] parts = token.split("\\.");
            if (parts.length < 2) return null;
            String payload = new String(android.util.Base64.decode(parts[1], android.util.Base64.URL_SAFE), StandardCharsets.UTF_8);
            JSONObject p = new JSONObject(payload);
            long id = p.optLong("id", 0);
            if (id <= 0) return null;
            return p.optString("name", "");
        } catch (Exception e) {
            return null;
        }
    }

    private McpHttpServer.Response notSupported(String what) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", "手机版暂不支持 " + what + " 接口");
            return McpHttpServer.Response.json(o.toString());
        } catch (Exception e) {
            return McpHttpServer.Response.notFound();
        }
    }

    private McpHttpServer.Response err(Exception e) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", e.getMessage() == null ? String.valueOf(e) : e.getMessage());
            return McpHttpServer.Response.json(o.toString());
        } catch (Exception ignored) {
            return McpHttpServer.Response.notFound();
        }
    }
}
