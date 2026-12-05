<script setup>
// 虚拟手柄：摇杆 + 六键 + START（旧 #pad 结构原样保留，keyecho 依赖 data-act）
</script>

<template>
  <div id="pad" aria-hidden="true">
    <span class="joyu">虚拟摇杆 · 拖动注入方向键</span>
    <div class="joy" id="joy">
      <span class="dir" id="joydir"></span>
      <span class="tick u">▲</span><span class="tick d">▼</span><span class="tick l">◀</span><span class="tick r">▶</span>
      <div class="stick" id="stick"><div class="cap"></div></div>
    </div>
    <div class="bt">
      <button class="a" data-act="a">A<small>轻腿</small></button>
      <button class="b" data-act="b">B<small>中腿</small></button>
      <button class="c" data-act="c">C<small>重拳</small></button>
      <button class="x" data-act="x">X<small>轻拳</small></button>
      <button class="y" data-act="y">Y<small>中拳</small></button>
      <button class="z" data-act="z">Z<small>滚冲</small></button>
    </div>
    <button class="stbtn" data-act="start">START</button>
  </div>
</template>
