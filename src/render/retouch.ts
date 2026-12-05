/**
 * Retoque de rostro en WebGL2: dibuja el cuadro de la cámara y, dentro de la máscara
 * de piel, aplica un filtro bilateral (suaviza sin borrar bordes), empareja el tono
 * y levanta las sombras. En ojos y cejas devuelve un poco de nitidez.
 * El lienzo tiene la resolución del video; el CSS lo espeja y lo ajusta a pantalla.
 */

const VERT = `#version 300 es
out vec2 vUv;
void main() {
  // Triángulo que cubre la pantalla; las texturas se suben sin invertir, así que se invierte Y.
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uVideo;
uniform sampler2D uSkin;
uniform sampler2D uFeat;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uAmount;
in vec2 vUv;
out vec4 outColor;

const int TAPS = 24;
const float GOLDEN = 2.39996323;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

void main() {
  vec3 c = texture(uVideo, vUv).rgb;
  // La máscara de la malla puede tocar pelo en sienes y frente: sólo cuenta lo que parece piel
  // (no muy oscuro y con más rojo que azul). El pelo oscuro queda intacto.
  float skinTone = smoothstep(0.10, 0.28, luma(c)) * smoothstep(-0.01, 0.06, c.r - c.b);
  float m = texture(uSkin, vUv).r * uAmount * skinTone;
  float f = texture(uFeat, vUv).r * uAmount;
  vec3 col = c;

  if (m > 0.004) {
    // Bilateral en espiral: pesa por distancia y por parecido de color.
    vec3 sum = c;
    float wsum = 1.0;
    for (int i = 1; i < TAPS; i++) {
      float fi = float(i);
      float r = sqrt(fi / float(TAPS)) * uRadius;
      float a = fi * GOLDEN;
      vec3 s = texture(uVideo, vUv + vec2(cos(a), sin(a)) * r * uTexel).rgb;
      vec3 d = s - c;
      float w = exp(-dot(d, d) * 110.0) * exp(-1.5 * (r * r) / (uRadius * uRadius));
      sum += s * w;
      wsum += w;
    }
    vec3 smoothed = sum / wsum;

    // El color se empareja más que la luz: tono parejo sin piel de plástico.
    float lc = luma(c);
    float ls = luma(smoothed);
    float lum = mix(lc, ls, m * 0.65);
    vec3 chroma = mix(c - lc, smoothed - ls, m * 0.9);
    col = chroma + lum;

    // Luz: levanta las sombras de la cara, casi sin tocar lo que ya está claro.
    float l = luma(col);
    col += m * 0.22 * (1.0 - l) * (1.0 - l);
  }

  if (f > 0.004) {
    // Nitidez en ojos y cejas (máscara de desenfoque).
    vec2 o = uTexel * 1.5;
    vec3 b = (texture(uVideo, vUv + vec2(o.x, 0.0)).rgb + texture(uVideo, vUv - vec2(o.x, 0.0)).rgb +
              texture(uVideo, vUv + vec2(0.0, o.y)).rgb + texture(uVideo, vUv - vec2(0.0, o.y)).rgb) * 0.25;
    col += f * 0.7 * (c - b);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export class Retouch {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private video: WebGLTexture;
  private skin: WebGLTexture;
  private feat: WebGLTexture;
  private uTexel: WebGLUniformLocation | null;
  private uRadius: WebGLUniformLocation | null;
  private uAmount: WebGLUniformLocation | null;
  private maskVersion = -1;

  private constructor(readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = link(gl, VERT, FRAG);
    gl.useProgram(this.program);
    this.video = texture(gl);
    this.skin = texture(gl);
    this.feat = texture(gl);
    // Máscaras vacías hasta que aparezca un rostro.
    for (const t of [this.skin, this.feat]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    gl.uniform1i(gl.getUniformLocation(this.program, "uVideo"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uSkin"), 1);
    gl.uniform1i(gl.getUniformLocation(this.program, "uFeat"), 2);
    this.uTexel = gl.getUniformLocation(this.program, "uTexel");
    this.uRadius = gl.getUniformLocation(this.program, "uRadius");
    this.uAmount = gl.getUniformLocation(this.program, "uAmount");
  }

  /** null si el navegador no tiene WebGL2: en ese caso se ve el video sin retoque. */
  static create(canvas: HTMLCanvasElement): Retouch | null {
    // Con alfa: hasta el primer cuadro el lienzo es transparente y se ve el video debajo.
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) return null;
    try {
      return new Retouch(canvas, gl);
    } catch (err) {
      console.error(err);
      return null;
    }
  }

  /**
   * @param amount 0..1, intensidad (sube al encontrar un rostro y baja al perderlo).
   * @param faceWidth ancho del rostro en píxeles del video: fija el radio del suavizado.
   */
  draw(
    video: HTMLVideoElement,
    masks: { skin: HTMLCanvasElement; features: HTMLCanvasElement; version: number },
    amount: number,
    faceWidth: number,
  ): void {
    const gl = this.gl;
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.video);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

    if (masks.version !== this.maskVersion && masks.skin.width > 1) {
      this.maskVersion = masks.version;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.skin);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, masks.skin);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.feat);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, masks.features);
    } else {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.skin);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.feat);
    }

    gl.useProgram(this.program);
    gl.uniform2f(this.uTexel, 1 / w, 1 / h);
    gl.uniform1f(this.uRadius, Math.min(14, Math.max(3, faceWidth * 0.025)));
    gl.uniform1f(this.uAmount, amount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture();
  if (!t) throw new Error("No se pudo crear la textura");
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "program");
  return p;
}
