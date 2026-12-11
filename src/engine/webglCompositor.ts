/**
 * WebGL2 compositor (PROJECT_SPEC §5.3): grading, transitions and the Before/After split in a
 * single full-screen fragment pass per frame.
 *
 * Two textures (A = outgoing / current clip, B = incoming clip) are graded independently with
 * their own uniforms, blended by the active transition, and the left side of the split shows the
 * same blend without grading. Textures are only re-uploaded when a frame's version changes, so
 * dragging a grade slider over a paused frame costs a uniform update and one draw.
 */
import type { ColorGradeParams } from '../types/studio';
import {
  OUTPUT_ASPECT,
  OUTPUT_HEIGHT,
  OUTPUT_WIDTH,
  TRANSITION_SHADER_ID,
  fitContain,
  type CompositeFrame,
  type Compositor,
  type FrameImage,
  type LayerInput,
} from './compositing';

const VERTEX_SHADER = /* glsl */ `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  // uv (0,0) is the top-left of the frame, matching how images are uploaded.
  v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_texA;
uniform sampler2D u_texB;
uniform int u_hasTexB;
uniform int u_transitionType;      // 0 none, 1 dissolve, 2 dip black, 3 dip white, 4 wipe left, 5 zoom blur
uniform float u_transitionProgress;
uniform float u_splitCompare;      // -1 off, else normalised x of the Before/After split
uniform float u_aspect;

// Grades packed per layer: basic = exposure, contrast, saturation, fade;
// tone = temperature, tint, highlights, shadows.
uniform vec4 u_basicA;
uniform vec4 u_toneA;
uniform float u_vignetteA;
uniform vec2 u_fitA;               // contain-fit scale of the source inside the frame
uniform float u_visibleA;          // 0 while the source has no frame yet
uniform vec4 u_basicB;
uniform vec4 u_toneB;
uniform float u_vignetteB;
uniform vec2 u_fitB;
uniform float u_visibleB;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 sampleFit(sampler2D tex, vec2 uv, vec2 fit) {
  vec2 st = (uv - 0.5) / fit + 0.5;
  if (st.x < 0.0 || st.x > 1.0 || st.y < 0.0 || st.y > 1.0) return vec3(0.0);
  return texture(tex, st).rgb;
}

// Zoomed (and optionally radially blurred) sample, used by the zoom-blur transition.
vec3 sampleZoom(sampler2D tex, vec2 uv, vec2 fit, float zoom, float blur) {
  vec2 base = 0.5 + (uv - 0.5) / zoom;
  if (blur < 0.0005) return sampleFit(tex, base, fit);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 10; i++) {
    float k = float(i) / 9.0;
    sum += sampleFit(tex, 0.5 + (base - 0.5) * (1.0 - blur * k), fit);
  }
  return sum / 10.0;
}

vec3 applyGrade(vec3 color, vec4 basic, vec4 tone, float vignette, vec2 uv) {
  float exposure = basic.x;
  float contrast = basic.y;
  float saturation = basic.z;
  float fade = basic.w;
  float temperature = tone.x;
  float tint = tone.y;
  float highlights = tone.z;
  float shadows = tone.w;

  // 1. Exposure, in stops (±1.4 at the ends of the slider).
  color *= exp2(exposure * 1.4);

  // 2. White balance: temperature trades red against blue, tint trades green against magenta.
  color *= vec3(
    1.0 + temperature * 0.15 + tint * 0.04,
    1.0 - tint * 0.1,
    1.0 - temperature * 0.18 + tint * 0.04
  );

  // 3. Highlights and shadows, masked by luminance.
  float luma = dot(color, LUMA);
  float shadowMask = 1.0 - smoothstep(0.0, 0.55, luma);
  float highlightMask = smoothstep(0.45, 1.0, luma);
  color += vec3(shadows * 0.3 * shadowMask + highlights * 0.3 * highlightMask);

  // 4. Contrast around mid grey.
  color = (color - 0.5) * (1.0 + contrast * 0.85) + 0.5;

  // 5. Saturation.
  luma = dot(color, LUMA);
  color = mix(vec3(luma), color, 1.0 + saturation);

  // 6. Fade: lift the darks toward a matte grey, more in shadows than highlights.
  luma = clamp(dot(color, LUMA), 0.0, 1.0);
  color = mix(color, vec3(0.28), fade * (1.0 - luma));

  // 7. Vignette, round regardless of aspect ratio.
  vec2 d = (uv - 0.5) * vec2(u_aspect, 1.0);
  float r = length(d) / length(vec2(u_aspect, 1.0) * 0.5);
  color *= 1.0 - vignette * 0.85 * smoothstep(0.3, 1.0, r);

  return color;
}

vec3 blendTransition(vec3 a, vec3 b, float p, vec2 uv) {
  if (u_transitionType == 1) {
    return mix(a, b, smoothstep(0.0, 1.0, p));
  }
  if (u_transitionType == 2 || u_transitionType == 3) {
    vec3 dip = u_transitionType == 2 ? vec3(0.0) : vec3(1.0);
    return p < 0.5
      ? mix(a, dip, smoothstep(0.0, 1.0, p * 2.0))
      : mix(dip, b, smoothstep(0.0, 1.0, p * 2.0 - 1.0));
  }
  if (u_transitionType == 4) {
    // Incoming clip enters from the right; the edge is feathered over 3% of the width.
    float feather = 0.03;
    float edge = mix(1.0 + feather, -feather, p);
    return mix(a, b, smoothstep(edge - feather * 0.5, edge + feather * 0.5, uv.x));
  }
  if (u_transitionType == 5) {
    return mix(a, b, smoothstep(0.3, 0.7, p));
  }
  return p < 0.5 ? a : b;
}

void main() {
  float p = clamp(u_transitionProgress, 0.0, 1.0);
  bool transition = u_hasTexB == 1;

  float zoomA = 1.0;
  float zoomB = 1.0;
  float blur = 0.0;
  if (transition && u_transitionType == 5) {
    float eased = smoothstep(0.0, 1.0, p);
    zoomA = 1.0 + 0.35 * eased;     // punch in on the outgoing shot
    zoomB = 1.35 - 0.35 * eased;    // incoming shot settles back to 1x
    blur = 0.14 * sin(p * 3.14159265);
  }

  vec3 rawA = sampleZoom(u_texA, v_uv, u_fitA, zoomA, blur) * u_visibleA;
  vec3 raw = rawA;
  vec3 graded = applyGrade(rawA, u_basicA, u_toneA, u_vignetteA, v_uv);

  if (transition) {
    vec3 rawB = sampleZoom(u_texB, v_uv, u_fitB, zoomB, blur) * u_visibleB;
    vec3 gradedB = applyGrade(rawB, u_basicB, u_toneB, u_vignetteB, v_uv);
    raw = blendTransition(rawA, rawB, p, v_uv);
    graded = blendTransition(graded, gradedB, p, v_uv);
  }

  vec3 color = (u_splitCompare >= 0.0 && v_uv.x < u_splitCompare) ? raw : graded;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

const UNIFORM_NAMES = [
  'u_texA',
  'u_texB',
  'u_hasTexB',
  'u_transitionType',
  'u_transitionProgress',
  'u_splitCompare',
  'u_aspect',
  'u_basicA',
  'u_toneA',
  'u_vignetteA',
  'u_fitA',
  'u_visibleA',
  'u_basicB',
  'u_toneB',
  'u_vignetteB',
  'u_fitB',
  'u_visibleB',
] as const;

type UniformName = (typeof UNIFORM_NAMES)[number];

interface UploadedFrame {
  source: FrameImage['source'];
  version: number;
  width: number;
  height: number;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown error';
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, 'a_position');
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown error';
    gl.deleteProgram(program);
    throw new Error(`Program link failed: ${log}`);
  }
  return program;
}

export class WebGLCompositor implements Compositor {
  readonly kind = 'webgl2' as const;
  readonly canvas: HTMLCanvasElement;

  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly textures: [WebGLTexture, WebGLTexture];
  private readonly uniforms: Record<UniformName, WebGLUniformLocation | null>;
  private readonly uploaded: [UploadedFrame | null, UploadedFrame | null] = [null, null];
  private readonly onContextLost: () => void;
  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
    this.onContextLost();
  };
  private lost = false;

  /**
   * Returns null when WebGL2 is unavailable or the shaders fail; the caller falls back to 2D.
   * `size` defaults to the 1280×720 programme; preset thumbnails use a smaller one.
   */
  static create(
    canvas: HTMLCanvasElement,
    onContextLost: () => void,
    size: { width: number; height: number } = { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT },
  ): WebGLCompositor | null {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) return null;
    try {
      return new WebGLCompositor(canvas, gl, onContextLost, size);
    } catch {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
  }

  private constructor(
    canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    onContextLost: () => void,
    size: { width: number; height: number },
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.onContextLost = onContextLost;
    canvas.width = size.width;
    canvas.height = size.height;

    this.program = createProgram(gl);
    this.uniforms = Object.fromEntries(
      UNIFORM_NAMES.map((name) => [name, gl.getUniformLocation(this.program, name)]),
    ) as Record<UniformName, WebGLUniformLocation | null>;

    // One oversized triangle covers the viewport with no diagonal seam.
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.textures = [this.createTexture(0), this.createTexture(1)];
    gl.useProgram(this.program);
    gl.uniform1i(this.uniforms.u_texA, 0);
    gl.uniform1i(this.uniforms.u_texB, 1);
    gl.uniform1f(this.uniforms.u_aspect, OUTPUT_ASPECT);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private createTexture(unit: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return texture;
  }

  private upload(unit: 0 | 1, image: FrameImage): void {
    const previous = this.uploaded[unit];
    if (previous && previous.source === image.source && previous.version === image.version) return;
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[unit]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (previous && previous.width === image.width && previous.height === image.height) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image.source);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image.source);
    }
    this.uploaded[unit] = {
      source: image.source,
      version: image.version,
      width: image.width,
      height: image.height,
    };
  }

  private setLayer(suffix: 'A' | 'B', unit: 0 | 1, layer: LayerInput): void {
    const { gl, uniforms } = this;
    if (layer.image) this.upload(unit, layer.image);
    const grade: ColorGradeParams = layer.grade;
    const fit: [number, number] = layer.image ? fitContain(layer.image.width, layer.image.height) : [1, 1];
    gl.uniform4f(uniforms[`u_basic${suffix}` as const], grade.exposure, grade.contrast, grade.saturation, grade.fade);
    gl.uniform4f(uniforms[`u_tone${suffix}` as const], grade.temperature, grade.tint, grade.highlights, grade.shadows);
    gl.uniform1f(uniforms[`u_vignette${suffix}` as const], grade.vignette);
    gl.uniform2f(uniforms[`u_fit${suffix}` as const], fit[0], fit[1]);
    gl.uniform1f(uniforms[`u_visible${suffix}` as const], layer.image ? 1 : 0);
  }

  render(frame: CompositeFrame, splitCompare: number): void {
    const { gl, uniforms } = this;
    if (this.lost || gl.isContextLost()) return;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (frame.kind === 'empty') {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }

    gl.useProgram(this.program);
    this.setLayer('A', 0, frame.a);
    if (frame.kind === 'transition') {
      this.setLayer('B', 1, frame.b);
      gl.uniform1i(uniforms.u_hasTexB, 1);
      gl.uniform1i(uniforms.u_transitionType, TRANSITION_SHADER_ID[frame.type]);
      gl.uniform1f(uniforms.u_transitionProgress, frame.progress);
    } else {
      gl.uniform1i(uniforms.u_hasTexB, 0);
      gl.uniform1i(uniforms.u_transitionType, 0);
      gl.uniform1f(uniforms.u_transitionProgress, 0);
    }
    gl.uniform1f(uniforms.u_splitCompare, splitCompare);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[0]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[1]);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    const { gl } = this;
    if (!gl.isContextLost()) {
      gl.deleteTexture(this.textures[0]);
      gl.deleteTexture(this.textures[1]);
      gl.deleteBuffer(this.buffer);
      gl.deleteVertexArray(this.vao);
      gl.deleteProgram(this.program);
      // Free the GPU context now instead of waiting for garbage collection.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.uploaded[0] = null;
    this.uploaded[1] = null;
  }
}
