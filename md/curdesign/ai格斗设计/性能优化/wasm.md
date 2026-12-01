# wasm
**WASM（WebAssembly）** 是一种低级二进制指令格式，给栈式虚拟机用，可以把 C/C++、Rust、Go 等语言编译后，在浏览器里以接近原生的速度运行，它不是一门给人直接手写的语言。

### 一句话理解
以前浏览器只能跑 JavaScript；WASM 相当于给浏览器开了一个「高性能计算沙盒」，把重计算代码打包成二进制 `.wasm` 文件，浏览器加载后直接执行。

### 核心特点
1. **接近原生性能**：二进制结构，体积小、加载快，不需要像 JS 那样做大量动态类型推断优化。
2. **跨语言编译目标**：C/C++、Rust、Go、Zig 等都能编译成 wasm。
3. **安全沙箱**：运行在浏览器隔离环境，不能直接碰系统，和 JS 互相调用。
4. **不只在浏览器**：配合 WASI，也能跑在服务器、边缘节点、嵌入式设备上。

### 和 JS 的分工
- **JavaScript**：负责页面 UI、DOM 交互、事件
- **WASM**：负责重型计算，比如视频编解码、3D 渲染、游戏物理引擎、大数据运算、加密算法

### 常见应用场景
- Web 版游戏（Unity / Unreal 导出网页）
- 在线 Photoshop、视频剪辑
- 音视频编解码
- 大型数据可视化、科学计算
- 一些网站的加密签名（爬虫逆向里经常见到）

### 简单流程
```
C++ / Rust 源码
   ↓ 编译
.wasm 二进制文件
   ↓ 浏览器加载
JS 调用 wasm 里导出的函数，传入参数、拿到结果
```



# WASM 和 JS 互相调用的简单示例，或者 WASI 是什么？
那我分两块讲：**WASM ↔ JS 怎么互相调用**，再简单说 **WASI**。

## 一、JS 调用 WASM

### 原理
`.wasm` 模块会导出一些函数；JS 通过 `WebAssembly.instantiate` 加载模块，然后拿到 `instance.exports`，直接调用导出函数。

### 最简单的例子（Rust 编译到 wasm）
Rust 代码 `lib.rs`：

```rust
#[no_mangle]
pub extern "C" fn add(a: i32, b: i32) -> i32 {
    a + b
}
```

编译出 `add.wasm` 后，JS：

```js
async function loadWasm() {
  const res = await fetch("add.wasm");
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes);

  // 调用 wasm 导出的 add
  const result = instance.exports.add(3, 5);
  console.log(result); // 8
}

loadWasm();
```

要点：
- `#[no_mangle]`：不让 Rust 改函数名，保证 JS 能按原名找到。
- `extern "C"`：使用 C ABI，wasm 通用调用约定。
- 基础数字（i32、f64 等）直接传；复杂对象（字符串、数组）不能直接传，要通过 **线性内存** 拷贝。

## 二、WASM 调用 JS

WASM 本身没有 DOM、`console`、网络能力，需要宿主（浏览器）提供函数。

JS 先把函数传给 wasm：

```js
const importObject = {
  env: {
    log: (n) => console.log("来自 wasm:", n)
  }
};

WebAssembly.instantiate(bytes, importObject)
  .then(({ instance }) => {
    instance.exports.run();
  });
```

Rust 侧声明导入：

```rust
extern "C" {
    fn log(n: i32);
}

#[no_mangle]
pub extern "C" fn run() {
    log(42); // 调用 JS 提供的 log
}
```

> 本质：wasm 是一个「纯计算盒子」，它需要的外部能力全部由宿主注入。

## 三、复杂数据：线性内存（Linear Memory）

这是最容易踩坑的地方。

WASM 只有一块连续的内存（`memory`），没有对象引用。
- JS 要传字符串给 wasm：先把字符串编码成字节，写入 wasm 的内存，再把内存地址 + 长度传给 wasm。
- wasm 返回字符串：把字节写到内存，返回指针和长度，JS 再从内存里读出来。

`wasm-bindgen`（Rust）、`emscripten`（C/C++）这类工具就是帮你自动做这件事，不用手动管理内存指针。

## 四、WASI 是什么

WASM 最早是给浏览器设计的，浏览器宿主提供 DOM、网络。
但如果想在 **服务器 / 命令行 / 嵌入式** 跑 wasm，浏览器那套 API 就没有了。

**WASI（WebAssembly System Interface）**：一套标准化的系统调用接口，定义 wasm 怎么访问文件、时钟、环境变量等，让 wasm 脱离浏览器，跑在通用运行时（Wasmtime、Wasmer、WasmEdge）里。

```
浏览器环境：WASM + 浏览器 API（DOM、WebGL）
服务端环境：WASM + WASI（文件、环境变量、网络）
```

### 简单对比
| | 浏览器 WASM | WASI |
|---|---|---|
| 宿主 | 浏览器 | Wasmtime / Wasmer 等运行时 |
| 能力 | DOM、Canvas、WebGL | 文件系统、环境变量、套接字 |
| 用途 | Web 应用、游戏 | CLI、Serverless、沙箱插件 |

如果你感兴趣，下一步可以：
1. 跑一个最小 Rust → wasm → JS 的 Demo
2. 看看 emscripten 把 C 代码编译成 wasm
3. 聊 Component Model（现代 wasm 组件模型，跨语言接口）

# WASM 性能问题。是否能实现硬软件加速，超级采样加速等。
先一句话结论：
**WASM 本身是 CPU 侧的运行时，不直接接管 GPU；硬件加速靠「WASM（CPU）+ WebGPU（GPU）」分工组合。超级采样（SSAA / MSAA / TAA）完全可以实现，但分两种路线：CPU 在 wasm 里做，或者直接走 GPU 光栅管线。**

## 一、WASM 的性能上限与瓶颈

### 1. WASM 能跑多快
数值型、分支少、连续内存的代码，WASM 一般能达到原生 C++ 的 **50%–80%**，比 JS 热循环快 1.5–4 倍。

主要优势：
- 强静态类型，没有 JS 的动态类型去优化、JIT 预热开销
- 线性内存布局连续，缓存友好
- 无 GC 停顿（Rust / C++）

### 2. 原生 WASM 的三大硬件加速手段
1. **SIMD128（Relaxed SIMD）**
   一条指令同时处理 4 个 f32 / 2 个 f64，对应 CPU 的 SSE / NEON。
   图像滤波、向量运算、音频 DSP、矩阵计算，普遍能拿到 2–4× 提升。

2. **多线程（Threads + SharedArrayBuffer + Atomics）**
   配合 Web Workers，多核并行。需要 Cross-Origin 隔离环境。
   叠加 SIMD，吞吐还能再翻倍。

3. **现代编译优化**
   LLVM / Cranelift 后端，自动向量化、内联、循环优化。

### 3. WASM 的瓶颈
- **调用边界开销**：JS ↔ wasm 传参、内存拷贝会变慢，频繁跨边界会吃掉性能。
- **内存模型限制**：只有一块线性内存，没有原生对象，复杂结构要手动序列化。
- **没有 GPU 指令能力**：wasm 不能直接写着色器、不能直接调度 GPU。
- **JIT 层**：浏览器 wasm 引擎（V8 / SpiderMonkey）仍然有一层运行时，和原生机器码还有差距。

## 二、硬件加速：GPU 部分由 WebGPU 承担

架构分工：

```
┌─────────────────────────────────────┐
│ WASM (CPU)                          │
│ 逻辑、物理模拟、任务分发、预处理      │
│ SIMD 做 CPU 侧批量计算               │
└──────────────┬──────────────────────┘
               │ 上传 buffer / texture
               ▼
┌─────────────────────────────────────┐
│ WebGPU (GPU)                        │
│ 顶点/片元着色器、compute shader       │
│ 光栅化、抗锯齿、后处理、并行计算       │
└─────────────────────────────────────┘
```

- **WebGPU**：浏览器官方 GPU API，底层对接 Vulkan / Metal / D3D12，比 WebGL 更现代。
- **WGSL**：WebGPU 的着色器语言，你写的渲染/计算逻辑跑在 GPU 上。
- WASM + WebGPU 是现在浏览器高性能图形、AI 推理、粒子系统的标准组合。

> 注意：WASM 不是 GPU 加速，它只是 CPU 侧的高效代码载体；GPU 加速必须走 WebGPU（或 WebGL）。

## 三、超级采样（SSAA）能不能做？

可以，两种实现路线：

### 方案 A：GPU 端 SSAA（推荐，游戏常见）
- 以高于目标分辨率渲染（例如目标 1080p，内部渲染 4K），再下采样到屏幕。
- 直接在 WebGPU 管线里完成：高分辨率 FBO → 片元着色器 / compute shader 做 box/gaussian 下采样。
- 优势：并行度极高，GPU 几千核心同时算，画面质量高。
- 缺点：显存和填充率开销大，老设备吃不消。

### 方案 B：WASM CPU 端 SSAA
- 在 wasm 里渲染超采样帧缓冲，用 SIMD128 做多次采样加权，再降采样。
- 适合离线图像处理、小规模画面、像素渲染。
- 缺点：高分辨率下 CPU 扛不住，帧率会掉得很厉害。

### 其他抗锯齿（WebGPU 也能做）
- **MSAA**：硬件多采样抗锯齿，光栅阶段自动支持。
- **TAA**：时间域抗锯齿，上一帧结果复用来平滑，现代游戏主流。
- **FXAA / SMAA**：后处理滤镜，在 compute / fragment shader 里跑。

## 四、实际选型建议

| 任务 | 推荐方案 |
|---|---|
| 物理模拟、粒子、数学运算、音频 | WASM + SIMD + 多线程 |
| 3D 渲染、画面抗锯齿、超采样、后处理 | WebGPU（WGSL） |
| AI 推理 / 大规模矩阵 | WebGPU compute shader 为主，WASM 做前后处理 |
| 纯 CPU 图像滤波（离线） | WASM SIMD |

## 五、还有几个容易混淆的点
1. **浏览器「硬件加速」开关**：只是让浏览器把合成、Canvas 渲染交给 GPU，不等于 WASM 自动加速。
2. **WASI + Wasmtime 服务端场景**：CPU 侧可以直接用 SIMD、多线程；GPU 就没有浏览器那套，一般要自己对接 CUDA / Vulkan。
3. **未来方向**：Component Model + WebGPU 标准绑定，跨语言互操作会更顺。



如果你想，我可以给你搭一个最小示例：WebGPU 里实现 SSAA 超采样管线，或者写一段 WASM SIMD 的像素滤波代码。

那我给你两个可直接看的最小示例：

1. **WebGPU SSAA 超采样（GPU 侧，推荐）**
2. **WASM SIMD 像素滤波（CPU 侧）**

先给 WebGPU SSAA，这是游戏里最标准的做法。

## 一、WebGPU：SSAA 超采样最小思路

### 核心原理

```
内部渲染分辨率 = 目标分辨率 × 超采样倍数（如 2x / 4x）
高分辨率帧缓冲 → 光栅渲染 → 下采样 → 屏幕
```

### 简化伪代码结构（WGSL + JS）

```
// vertex.wgsl
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
  var out: VertexOutput;
  let verts = array(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0),  vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  let p = verts[idx];
  out.position = vec4f(p, 0.0, 1.0);
  out.uv = p * 0.5 + 0.5;
  return out;
}
```

下采样片元着色器（2x SSAA，4 个采样点平均）：

```
// downsample.wgsl
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let texSize = textureDimensions(tex);
  let texel = 1.0 / vec2f(texSize);

  // 2x2 四个采样点
  let c00 = textureSample(tex, samp, uv + texel * vec2(-0.5, -0.5));
  let c10 = textureSample(tex, samp, uv + texel * vec2( 0.5, -0.5));
  let c01 = textureSample(tex, samp, uv + texel * vec2(-0.5,  0.5));
  let c11 = textureSample(tex, samp, uv + texel * vec2( 0.5,  0.5));

  return (c00 + c10 + c01 + c11) * 0.25;
}
```

JS 侧关键步骤：

```
const scale = 2; // SSAA 2x
const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("webgpu");

const adapter = await navigator.gpu.requestAdapter();
const device = await adapter.requestDevice();

const width = canvas.width;
const height = canvas.height;

// 1. 创建高分辨率渲染目标
const ssaaTexture = device.createTexture({
  size: [width * scale, height * scale],
  format: navigator.gpu.getPreferredCanvasFormat(),
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
});
const ssaaView = ssaaTexture.createView();

// 2. Pass A：在 ssaaTexture 里渲染场景（高分辨率）
// 3. Pass B：把 ssaaTexture 采样下采样，画到画布
```

### SSAA 倍数权衡

- **2x SSAA**：分辨率 ×2，像素数 ×4，画质明显提升，性能开销可控。
- **4x SSAA**：像素数 ×16，画质更好，现代独显可承受，核显容易掉帧。
- **8x**：基本只在离线渲染用，实时几乎不推荐。

### 替代：MSAA（更省）

SSAA 是全分辨率渲染；**MSAA** 只在边缘像素做多采样，填充率开销小很多，WebGPU 原生支持 multisample render target，实时游戏更常用。

---

## 二、WASM SIMD：CPU 侧像素滤波示例（Rust）

这里用 SIMD128 同时处理 4 个 f32，做简单的亮度调整。

```
#[cfg(target_arch = "wasm32")]
use core::arch::wasm32::*;

/// 批量亮度调整，SIMD 处理 4 个通道一组
#[no_mangle]
pub extern "C" fn brightness(
    ptr: *mut f32,
    count: i32,
    factor: f32,
) {
    if ptr.is_null() { return; }
    unsafe {
        let mut i = 0;
        let factor_vec = f32x4_splat(factor);

        // 4 个一组
        while i + 4 <= count {
            let p = ptr.add(i as usize);
            let v = v128_load(p as *const v128);
            let out = f32x4_mul(v, factor_vec);
            v128_store(p as *mut v128, out);
            i += 4;
        }

        // 尾部标量处理
        while i < count {
            *ptr.add(i as usize) *= factor;
            i += 1;
        }
    }
}
```

编译时开启 SIMD：

```
RUSTFLAGS="-C target-feature=+simd128" cargo build --target wasm32-unknown-unknown --release
```

JS 调用：

```
async function runBrightness() {
  const mod = await WebAssembly.instantiateStreaming(fetch("brightness.wasm"));
  const { memory, brightness } = mod.instance.exports;

  const data = new Float32Array([0.2, 0.5, 0.8, 1.0, 0.3, 0.6]);

  // 把数据写入 wasm 线性内存
  const offset = 0; // 一般由 allocator 返回
  const mem = new Float32Array(memory.buffer, offset, data.length);
  mem.set(data);

  brightness(offset, data.length, 1.5);
  console.log(Array.from(mem));
}
```

> 
> 这里只是演示 SIMD 思路；生产里建议用 `wasm-bindgen`，内存分配和字符串/数组传输交给工具，不要手动管理指针。

---

## 三、怎么选

| 场景 | 选谁 |
| --- | --- |
| 实时 3D、抗锯齿、超采样、后处理 | WebGPU（WGSL） |
| 物理、数值、音频、CPU 批处理 | WASM + SIMD + Worker |
| 离线图像批量处理 | WASM SIMD，量很大就上 WebGPU compute |

要不要我继续：

- 完整可运行的 WebGPU SSAA 单文件 HTML？
- 还是对比 SSAA / MSAA / TAA / FXAA 的开销和画质？