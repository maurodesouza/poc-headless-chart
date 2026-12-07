// The WebGL marks painter's programs (GLSL ES 3.00), every one reading positions in a layout's
// space less an origin, mapped by the view transform as uniforms (`u_k`, `u_t`): a zoom, a pan
// or a camera step of a buffer layout sets uniforms only. A vertex may add an offset in layout
// units scaled by the transform's size factor (`u_size`): an arc's rim around its centre stays
// round whatever the two axes' scales, as `shapeAt` draws it on the canvas.
// - fills: triangles (rect, arc, ribbon and candle or box bodies, polygon fans and covers);
// - circles: one instanced quad per point, its disc or its ring shaded with an anti-aliased edge;
// - segments: one instanced quad per stroke segment, a capsule as wide as the look's line (round
//   caps and joins, as the canvas strokes them).

const TRANSFORM = `
uniform vec2 u_k;
uniform vec2 u_t;
uniform vec2 u_viewport;
uniform float u_size;
vec2 cssOf(vec2 position) {
    return u_k * position + u_t;
}
vec4 clipOf(vec2 css) {
    return vec4(css.x / u_viewport.x * 2.0 - 1.0, 1.0 - css.y / u_viewport.y * 2.0, 0.0, 1.0);
}
`;

export const FILL_VERTEX = `#version 300 es
in vec2 a_position;
in vec2 a_offset;
in vec2 a_pixel;
${TRANSFORM}
void main() {
    gl_Position = clipOf(cssOf(a_position) + a_offset * u_size + a_pixel);
}
`;

export const FLAT_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 u_color;
out vec4 color;
void main() {
    color = vec4(u_color.rgb * u_color.a, u_color.a);
}
`;

export const CIRCLE_VERTEX = `#version 300 es
in vec2 a_center;
in float a_radius;
uniform float u_lineWidth;
${TRANSFORM}
out vec2 v_offset;
out float v_radius;
void main() {
    vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID & 2) >> 1)) * 2.0 - 1.0;
    float reach = a_radius + u_lineWidth * 0.5 + 1.0;
    v_offset = corner * reach;
    v_radius = a_radius;
    gl_Position = clipOf(cssOf(a_center) + v_offset);
}
`;

export const CIRCLE_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 u_color;
uniform float u_stroke;
uniform float u_lineWidth;
in vec2 v_offset;
in float v_radius;
out vec4 color;
void main() {
    float d = length(v_offset);
    float coverage = u_stroke > 0.5
        ? clamp(u_lineWidth * 0.5 - abs(d - v_radius) + 0.5, 0.0, 1.0)
        : clamp(v_radius - d + 0.5, 0.0, 1.0);
    if (coverage <= 0.0) discard;
    float alpha = u_color.a * coverage;
    color = vec4(u_color.rgb * alpha, alpha);
}
`;

export const SEGMENT_VERTEX = `#version 300 es
in vec2 a_from;
in vec2 a_fromOffset;
in vec2 a_to;
in vec2 a_toOffset;
uniform float u_lineWidth;
${TRANSFORM}
out vec2 v_point;
flat out vec2 v_from;
flat out vec2 v_to;
void main() {
    vec2 from = cssOf(a_from) + a_fromOffset * u_size;
    vec2 to = cssOf(a_to) + a_toOffset * u_size;
    vec2 along = to - from;
    float span = length(along);
    vec2 direction = span > 0.0 ? along / span : vec2(1.0, 0.0);
    vec2 normal = vec2(-direction.y, direction.x);
    float end = float(gl_VertexID & 1);
    float side = (gl_VertexID & 2) == 0 ? -1.0 : 1.0;
    float reach = u_lineWidth * 0.5 + 1.0;
    vec2 css = mix(from, to, end) + normal * side * reach
        + direction * (end * 2.0 - 1.0) * reach;
    v_point = css;
    v_from = from;
    v_to = to;
    gl_Position = clipOf(css);
}
`;

export const SEGMENT_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 u_color;
uniform float u_lineWidth;
in vec2 v_point;
flat in vec2 v_from;
flat in vec2 v_to;
out vec4 color;
void main() {
    vec2 along = v_to - v_from;
    float span = dot(along, along);
    float t = span > 0.0 ? clamp(dot(v_point - v_from, along) / span, 0.0, 1.0) : 0.0;
    float d = length(v_point - (v_from + along * t));
    float coverage = clamp(u_lineWidth * 0.5 - d + 0.5, 0.0, 1.0);
    if (coverage <= 0.0) discard;
    float alpha = u_color.a * coverage;
    color = vec4(u_color.rgb * alpha, alpha);
}
`;
