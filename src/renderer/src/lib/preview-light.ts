import type { WebGLProgramParametersWithUniforms } from 'three'

/** Where a material's shader adds up the lights, before any environment map. */
export const LIGHTS_CHUNK = '#include <lights_fragment_begin>'

/**
 * For the `onBeforeCompile` of the preview's standard materials: keep the reflection of ambient
 * light off them, so it only lights them evenly. The reflection does not go by a material's
 * color, so it turns the near-black floor of the dark theme gray and washes out the bins, and
 * no ambient intensity suits both.
 */
export function withoutAmbientReflection(
  shader: Pick<WebGLProgramParametersWithUniforms, 'fragmentShader'>
): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    LIGHTS_CHUNK,
    `${LIGHTS_CHUNK}\n\tradiance = vec3( 0.0 );`
  )
}
