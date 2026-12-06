// The WebGL painter's two programs (GLSL ES 3.00): points (squares, or discs with an anti-aliased
// rim) and line segments (one instanced quad per segment, as wide as the line token; edges
// anti-aliased by the context's multisampling). Values are
// uploaded once as two floats each (a high and a low part of the value less the series' origin),
// so a zoom far into a time axis keeps its precision; a frame sets only uniforms: the domain's
// start (split the same way), the scale in CSS pixels per unit, and the viewport.

const PROJECT = `
uniform vec2 u_startHi;
uniform vec2 u_startLo;
uniform vec2 u_scale;
uniform vec2 u_offset;
uniform vec2 u_viewport;
vec2 cssOf(vec2 hi, vec2 lo) {
    return u_offset + ((hi - u_startHi) + (lo - u_startLo)) * u_scale;
}
vec4 clipOf(vec2 css) {
    return vec4(css.x / u_viewport.x * 2.0 - 1.0, 1.0 - css.y / u_viewport.y * 2.0, 0.0, 1.0);
}
`;

export const POINT_VERTEX = `#version 300 es
in vec2 a_hi;
in vec2 a_lo;
uniform float u_size;
${PROJECT}
void main() {
    vec2 css = cssOf(a_hi, a_lo);
    gl_Position = (isnan(css.x) || isnan(css.y)) ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(css);
    gl_PointSize = u_size;
}
`;

// highp in the fragment stages: a uniform both stages declare (`u_size`) must have one precision,
// and the vertex stage's default is highp (a mismatch fails to link)
export const POINT_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 u_color;
uniform float u_round;
uniform float u_size;
out vec4 color;
void main() {
    float alpha = u_color.a;
    if (u_round > 0.5) {
        float r = length(gl_PointCoord - vec2(0.5)) * u_size;
        alpha *= clamp(u_size * 0.5 - r + 0.5, 0.0, 1.0);
        if (alpha <= 0.0) discard;
    }
    color = vec4(u_color.rgb * alpha, alpha);
}
`;

export const LINE_VERTEX = `#version 300 es
in vec2 a_fromHi;
in vec2 a_fromLo;
in vec2 a_toHi;
in vec2 a_toLo;
uniform float u_halfWidth;
${PROJECT}
void main() {
    vec2 from = cssOf(a_fromHi, a_fromLo);
    vec2 to = cssOf(a_toHi, a_toLo);
    if (isnan(from.x) || isnan(from.y) || isnan(to.x) || isnan(to.y)) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }
    vec2 along = to - from;
    float span = length(along);
    vec2 direction = span > 0.0 ? along / span : vec2(1.0, 0.0);
    vec2 normal = vec2(-direction.y, direction.x);
    float end = float(gl_VertexID & 1);
    float side = (gl_VertexID & 2) == 0 ? -1.0 : 1.0;
    // square ends half a width past each point: consecutive segments overlap at their joins
    vec2 css = mix(from, to, end) + normal * side * u_halfWidth
        + direction * (end * 2.0 - 1.0) * u_halfWidth;
    gl_Position = clipOf(css);
}
`;

export const LINE_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 u_color;
out vec4 color;
void main() {
    color = vec4(u_color.rgb * u_color.a, u_color.a);
}
`;

/** A linked program and where its inputs are. */
export interface Program {
    readonly program: WebGLProgram;
    readonly uniform: (name: string) => WebGLUniformLocation | null;
    readonly attribute: (name: string) => number;
}

function compile(
    gl: WebGL2RenderingContext,
    type: number,
    source: string,
): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("WebGL could not create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(`WebGL shader: ${gl.getShaderInfoLog(shader) ?? ""}`);
    }
    return shader;
}

/** Compiles and links a program, its locations looked up once each. */
export function createProgram(
    gl: WebGL2RenderingContext,
    vertex: string,
    fragment: string,
): Program {
    const program = gl.createProgram();
    if (!program) throw new Error("WebGL could not create a program");
    const shaders = [
        compile(gl, gl.VERTEX_SHADER, vertex),
        compile(gl, gl.FRAGMENT_SHADER, fragment),
    ];
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    // linked (or not), the shaders are not needed: they go with the program
    for (const shader of shaders) gl.deleteShader(shader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        throw new Error(
            `WebGL program: ${gl.getProgramInfoLog(program) ?? ""}`,
        );
    }
    const uniforms = new Map<string, WebGLUniformLocation | null>();
    const attributes = new Map<string, number>();
    return {
        program,
        uniform: (name) => {
            if (!uniforms.has(name))
                uniforms.set(name, gl.getUniformLocation(program, name));
            return uniforms.get(name) ?? null;
        },
        attribute: (name) => {
            let location = attributes.get(name);
            if (location === undefined) {
                location = gl.getAttribLocation(program, name);
                attributes.set(name, location);
            }
            return location;
        },
    };
}

/**
 * A series' values as the shaders read them: per point `[xHi, yHi, xLo, yLo]` (float32), each
 * value less the origin, split so that hi + lo is the float64 difference to ~1e-14.
 */
export function encodeValues(
    x: Float64Array,
    y: Float64Array,
    length: number,
    originX: number,
    originY: number,
    /** a buffer to write into (at least `length × 4` floats); default a new one */
    into?: Float32Array,
): Float32Array {
    const out =
        into && into.length >= length * 4 ? into : new Float32Array(length * 4);
    for (let i = 0; i < length; i++) {
        const dx = (x[i] as number) - originX;
        const dy = (y[i] as number) - originY;
        const hx = Math.fround(dx);
        const hy = Math.fround(dy);
        out[i * 4] = hx;
        out[i * 4 + 1] = hy;
        out[i * 4 + 2] = dx - hx;
        out[i * 4 + 3] = dy - hy;
    }
    return out;
}

/** A float64 split the same way: `[hi, lo]`. */
export function splitValue(value: number): readonly [number, number] {
    const hi = Math.fround(value);
    return [hi, value - hi];
}
