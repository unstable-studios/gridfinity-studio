import { ShaderChunk, ShaderLib } from 'three'
import { describe, expect, it } from 'vitest'
import { LIGHTS_CHUNK, withoutAmbientReflection } from '../preview-light'

describe('withoutAmbientReflection', () => {
  it('clears the ambient reflection right after the lights are added up', () => {
    const { fragmentShader } = ShaderLib.standard
    expect(fragmentShader.split(LIGHTS_CHUNK)).toHaveLength(2)
    const shader = { fragmentShader }
    withoutAmbientReflection(shader)
    const cleared = 'radiance = vec3( 0.0 );'
    expect(shader.fragmentShader.split(LIGHTS_CHUNK)[1].trim().startsWith(cleared)).toBe(true)
    // Nothing else changes.
    expect(shader.fragmentShader.replace(`\n\t${cleared}`, '')).toBe(fragmentShader)
  })

  // If an update of three moves the reflection, the edit above would miss it without a word.
  it('clears the variable that three keeps the ambient reflection in', () => {
    expect(ShaderChunk.lights_fragment_begin).toContain('vec3 radiance = getIndirectLightRadiance(')
    expect(ShaderChunk.lights_fragment_end).toContain('RE_IndirectSpecular( radiance,')
  })
})
