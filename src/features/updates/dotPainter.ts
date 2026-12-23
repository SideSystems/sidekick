export type Rgb = readonly [number, number, number];

const DOT_VERTEX = `
attribute vec4 dot;
attribute vec3 paint;
uniform vec3 view;
varying vec4 v_paint;
varying float v_edge;
void main() {
  gl_Position = vec4(dot.x / view.x * 2.0 - 1.0, 1.0 - dot.y / view.y * 2.0, 0.0, 1.0);
  gl_PointSize = dot.z * 2.0 * view.z + 1.0;
  v_paint = vec4(paint, dot.w);
  v_edge = 2.0 / gl_PointSize;
}`;
const DOT_FRAGMENT = `
precision mediump float;
varying vec4 v_paint;
varying float v_edge;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(v_paint.rgb, 1.0) * v_paint.a * (1.0 - smoothstep(1.0 - v_edge, 1.0, d));
}`;
const PICTURE_VERTEX = `
attribute vec2 corner;
varying vec2 at;
void main() {
  at = vec2(corner.x, -corner.y) * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;
const PICTURE_FRAGMENT = `
precision highp float;
uniform sampler2D picture;
uniform vec2 size;
uniform float hole;
uniform float cell;
varying vec2 at;
void main() {
  vec2 place = (floor(at * size / cell) + 0.5) * cell;
  float ragged = fract(sin(dot(floor(place), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  if (distance(place, size * 0.5) + ragged * 120.0 < hole) discard;
  gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0);
}`;
const FLOATS = 7;

export interface DotPainter {
  /** Fits the canvas to the window. */
  resize(width: number, height: number): void;
  /** The picture under the dots, over the whole window, in cells of this many px. */
  setPicture(picture: ImageBitmap, cell: number): void;
  /** Adds a round dot to the frame, over those added before. */
  dot(x: number, y: number, radius: number, color: Rgb, alpha: number): void;
  /** Shows the frame and starts the next one; the picture has a ragged hole of this radius in the middle, `null` leaves it out. */
  show(hole: number | null): void;
}

/**
 * Paints tens of thousands of round dots in one go on the graphics card; a 2D canvas takes them one by one, which stutters while a
 * game keeps the card busy. Null where there is no WebGL.
 */
export function dotPainter(canvas: HTMLCanvasElement): DotPainter | null {
  const gl = canvas.getContext("webgl", { antialias: false, depth: false });
  if (!gl) return null;
  const build = (vertex: string, fragment: string) => {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
  };
  const dots = build(DOT_VERTEX, DOT_FRAGMENT);
  const picture = build(PICTURE_VERTEX, PICTURE_FRAGMENT);
  if (!dots || !picture) return null;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const dotBuffer = gl.createBuffer();
  const cornerBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const dotAt = gl.getAttribLocation(dots, "dot");
  const paintAt = gl.getAttribLocation(dots, "paint");
  const cornerAt = gl.getAttribLocation(picture, "corner");
  let hasPicture = false;
  let data = new Float32Array(FLOATS * 8192);
  let used = 0;
  return {
    resize(width, height) {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(dots);
      gl.uniform3f(gl.getUniformLocation(dots, "view"), width, height, dpr);
      gl.useProgram(picture);
      gl.uniform2f(gl.getUniformLocation(picture, "size"), width, height);
    },
    setPicture(image, cell) {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.useProgram(picture);
      gl.uniform1f(gl.getUniformLocation(picture, "cell"), cell);
      hasPicture = true;
    },
    dot(x, y, radius, color, alpha) {
      if (used + FLOATS > data.length) {
        const more = new Float32Array(data.length * 2);
        more.set(data);
        data = more;
      }
      data[used] = x;
      data[used + 1] = y;
      data[used + 2] = radius;
      data[used + 3] = alpha;
      data[used + 4] = color[0];
      data[used + 5] = color[1];
      data[used + 6] = color[2];
      used += FLOATS;
    },
    show(hole) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (hasPicture && hole !== null) {
        gl.useProgram(picture);
        gl.uniform1f(gl.getUniformLocation(picture, "hole"), hole);
        gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
        gl.enableVertexAttribArray(cornerAt);
        gl.vertexAttribPointer(cornerAt, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disableVertexAttribArray(cornerAt);
      }
      gl.useProgram(dots);
      gl.bindBuffer(gl.ARRAY_BUFFER, dotBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, used), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(dotAt);
      gl.enableVertexAttribArray(paintAt);
      gl.vertexAttribPointer(dotAt, 4, gl.FLOAT, false, FLOATS * 4, 0);
      gl.vertexAttribPointer(paintAt, 3, gl.FLOAT, false, FLOATS * 4, 16);
      gl.drawArrays(gl.POINTS, 0, used / FLOATS);
      gl.disableVertexAttribArray(dotAt);
      gl.disableVertexAttribArray(paintAt);
      used = 0;
    },
  };
}
