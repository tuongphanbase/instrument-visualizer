/* Mạng U-Net của Spleeter (Deezer, MIT) viết lại cho TensorFlow.js. Trọng số lưu 8 bit, nạp lên thành số thực.
 * Vào: độ lớn phổ [1, 512, 1024, 2]. Ra: mặt nạ 0..1 cùng cỡ. */
self.buildUnet = (buffer, layers) => {
  const vec = (at, n) => tf.tensor1d(new Float32Array(buffer, at, n).slice());
  /* conv2dTranspose của bản wasm chậm gấp nhiều lần conv2d. Phép phóng to gấp đôi với lõi 5x5 bằng đúng một conv2d
   * lõi 3x3 ra gấp 4 số kênh rồi depthToSpace, nên lúc nạp ta xếp lại trọng số sang dạng đó. */
  const unfold = (w, [, , out, into]) => {
    const f = new Float32Array(9 * into * 4 * out);
    for (let rh = 0; rh < 2; rh++) for (let rw = 0; rw < 2; rw++) for (let th = 0; th < 3; th++) for (let tw = 0; tw < 3; tw++) {
      const kh = 2 * (1 - th) + rh + 1, kw = 2 * (1 - tw) + rw + 1;
      if (kh < 0 || kh > 4 || kw < 0 || kw > 4) continue;
      for (let o = 0; o < out; o++) for (let i = 0; i < into; i++) f[((th * 3 + tw) * into + i) * 4 * out + (rh * 2 + rw) * out + o] = w[((kh * 5 + kw) * out + o) * into + i];
    }
    return tf.tensor4d(f, [3, 3, into, 4 * out]);
  };
  const L = layers.map((l) => {
    const size = l.shape.reduce((a, b) => a * b, 1), q = new Uint8Array(buffer, l.weights, size), w = new Float32Array(size);
    for (let i = 0; i < size; i++) w[i] = q[i] * l.scale + l.min;
    return { w: l.kind === 'up' ? unfold(w, l.shape) : tf.tensor(w, l.shape), b: vec(l.bias, l.out), mul: l.mul === undefined ? null : vec(l.mul, l.out), add: l.add === undefined ? null : vec(l.add, l.out), out: l.out };
  });
  const norm = (x, l) => tf.add(tf.mul(x, l.mul), l.add);
  return (input) => {
    let x = input;
    const skips = [];
    for (let i = 0; i < 6; i++) {
      const y = tf.fused.conv2d({ x, filter: L[i].w, strides: 2, pad: 'same', bias: L[i].b });
      skips.push(y);
      if (i < 5) x = tf.elu(norm(y, L[i]));
    }
    x = skips[5];
    for (let i = 0; i < 6; i++) {
      const l = L[6 + i];
      x = norm(tf.elu(tf.add(tf.depthToSpace(tf.conv2d(x, l.w, 1, 'same'), 2), l.b)), l);
      if (i < 5) x = tf.concat([skips[4 - i], x], 3);
    }
    return tf.sigmoid(tf.add(tf.conv2d(x, L[12].w, 1, 'same', 'NHWC', 2), L[12].b));
  };
};
