uniform float time;
uniform vec3 tint;
varying vec2 aperture;
varying vec3 surface;

void main() {
	vec2 p = aperture;
	float r = length(p);
	float angle = atan(p.y, p.x);
	float whirl = angle + 2.5 * r - time * 0.18;
	float fleck = sin(whirl * 13.0 + sin(r * 19.0 - time));
	float ray = sin(whirl * 29.0 - 1.4 * r + fleck) * 0.5 + 0.5;
	float fog = sin(3.0 * whirl - sin(whirl + time * 0.57)) * 0.5 + 0.5;
	float inner = exp(-r * r * 5.0);
	float edge = pow(r, 12.0);
	float iris = (0.07 + 0.17 * fog + pow(ray, 4.0) * 0.12) * smoothstep(0.3, 0.9, r);
	float caustic = pow(max(0.0, 1.0 - abs(r - 0.8 + 0.04 * fleck) * 6.0), 4.0);
	vec3 color = vec3(0.003, 0.008, 0.06) + tint * (inner * 0.65 + iris + caustic * 0.32 + edge);
	color += vec3(0.23, 0.8, 1.) * pow(1.0 - abs(surface.z), 2.5);
	color += vec3(0.68, 0.96, 1.) * pow(max(0.0, dot(surface, normalize(vec3(-0.32, 0.51, 1.)))), 90.0);
	color += vec3(0.5, 0.9, 1.) * (pow(max(0.,1. - abs(p.y) * 13.), 3.) + 0.16 * inner);
	gl_FragColor = vec4(color, 1.0);
	#include <colorspace_fragment>
}
