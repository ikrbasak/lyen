// Draws many squares with the round corner of the piece, on the graphics card, because there are ten
// thousand and more of them in each frame.

const cfg = {
  /** Left, top, size, red, green and blue of each. */
  parts: { place: 3, color: 3 },
  bytes: 4,
} as const;

/** So many numbers describe one square. */
export const stride = cfg.parts.place + cfg.parts.color;

const code = {
  corner: `
    attribute vec3 place;
    attribute vec3 color;
    uniform vec2 area;
    uniform float scale;
    varying vec3 tone;
    varying float size;
    void main() {
      gl_Position = vec4(place.x / area.x * 2.0 - 1.0, 1.0 - place.y / area.y * 2.0, 0.0, 1.0);
      size = place.z * scale;
      gl_PointSize = size + 2.0;
      tone = color;
    }`,
  // The corner has a radius of 0.375, as \`--round\`. Edges are soft over one pixel.
  dot: `
    precision highp float;
    varying vec3 tone;
    varying float size;
    void main() {
      vec2 at = (gl_PointCoord - 0.5) * (size + 2.0) / size + 0.5;
      vec2 far = abs(at - 0.5) - 0.5;
      float edge = max(far.x, far.y);
      if (at.x < 0.375 && at.y > 0.625) {
        edge = max(edge, distance(at, vec2(0.375, 0.625)) - 0.375);
      }
      float alpha = clamp(0.5 - edge * size, 0.0, 1.0);
      gl_FragColor = vec4(tone * alpha, alpha);
    }`,
} as const;

/** Draws squares into a canvas. */
export type Points = (list: Float32Array, scale: number) => void;

function build(pen: WebGLRenderingContext): WebGLProgram {
  const program = pen.createProgram();
  for (const [kind, text] of [
    [pen.VERTEX_SHADER, code.corner],
    [pen.FRAGMENT_SHADER, code.dot],
  ] as const) {
    const shader = pen.createShader(kind);
    if (shader) {
      pen.shaderSource(shader, text);
      pen.compileShader(shader);
      pen.attachShader(program, shader);
    }
  }
  pen.linkProgram(program);
  return program;
}

/**
 * Makes a canvas ready for squares.
 *
 * @param canvas - Where they are drawn.
 * @returns What draws them, or nothing where the browser has no WebGL.
 */
export function points(canvas: HTMLCanvasElement): Points | undefined {
  const pen = canvas.getContext('webgl', { antialias: false });
  if (!pen) {
    return undefined;
  }
  const program = build(pen);
  if (pen.getProgramParameter(program, pen.LINK_STATUS) !== true) {
    return undefined;
  }
  pen.useProgram(program);
  pen.bindBuffer(pen.ARRAY_BUFFER, pen.createBuffer());
  for (const [name, size, from] of [
    ['place', cfg.parts.place, 0],
    ['color', cfg.parts.color, cfg.parts.place],
  ] as const) {
    const at = pen.getAttribLocation(program, name);
    pen.enableVertexAttribArray(at);
    pen.vertexAttribPointer(at, size, pen.FLOAT, false, stride * cfg.bytes, from * cfg.bytes);
  }
  pen.enable(pen.BLEND);
  pen.blendFunc(pen.ONE, pen.ONE_MINUS_SRC_ALPHA);
  const area = pen.getUniformLocation(program, 'area');
  const ratio = pen.getUniformLocation(program, 'scale');
  return (list, scale) => {
    pen.viewport(0, 0, canvas.width, canvas.height);
    pen.clear(pen.COLOR_BUFFER_BIT);
    pen.uniform2f(area, canvas.width / scale, canvas.height / scale);
    pen.uniform1f(ratio, scale);
    pen.bufferData(pen.ARRAY_BUFFER, list, pen.DYNAMIC_DRAW);
    pen.drawArrays(pen.POINTS, 0, list.length / stride);
  };
}
