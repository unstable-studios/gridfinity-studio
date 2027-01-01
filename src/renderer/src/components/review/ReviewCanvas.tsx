import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useCursor } from '@react-three/drei'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useReviewPrefs } from '@/hooks/useReviewPrefs'
import { useTheme } from '@unstable-studios/ui'
import { resolveColors, type CanvasThemeColors } from '@/lib/theme-config'
import type { BakeResult } from '@/hooks/useProject'
import { useLayoutEngineContext } from '@/layout-engine'
import { pressExportMenuAway, useExport, useExporting, useExportMenuOpen } from '@/hooks/useExport'
import { boundsKey, frameBounds } from '@/lib/camera-framing'
import type { Bounds3 } from '@/lib/camera-framing'
import { liftOf } from '@/lib/export-items'
import type { ExportItem } from '@/lib/export-items'
import { coveredByLeftPanel } from '@/lib/outline-panel'
import { LEFT_PANEL_ROOM } from '@/lib/window-layout'
import { partInScene, plateCorners } from '@/lib/print-plates'
import type { PlatePlan } from '@/lib/print-plates'
import { LEFT_OUT_OPACITY, glowIntensity, isClick, leftOutColor } from '@/lib/preview-pick'
import { withoutAmbientReflection } from '@/lib/preview-light'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'

const CAMERA_KEY = 'gfstudio:reviewCamera'

interface BakedMeshData {
  positions: Float32Array
  colors: Float32Array
  indices: Uint32Array
  normals: Float32Array
}

interface ItemPlacement {
  id: string
  kind: ExportItem['kind']
  mesh: BakedMeshData
  /** Its middle in the scene, and how high it stands. */
  position: [number, number, number]
  rotation: [number, number, number]
  /** How far it reaches along the scene's x and z. */
  width: number
  depth: number
}

/** A print bed in the scene, by its front-left corner. */
interface Bed {
  x: number
  z: number
  width: number
  depth: number
}

/** Stands a mesh, which is built z-up, on the floor. */
const UPRIGHT: [number, number, number] = [-Math.PI / 2, 0, 0]

const BED_THICKNESS = 3
/** How tall a plate's label is, as a share of the bed's longer side. */
const PLATE_LABEL_SHARE = 0.08

interface SavedCamera {
  /** Layout the camera was saved for; see `boundsKey`. */
  layoutKey: string | null
  pos: [number, number, number]
  target: [number, number, number]
}

const MAX_CAMERA_DISTANCE = 2000
// Beyond the furthest orbit plus the floor, so zooming out never clips, even with a plate for
// each of hundreds of bins. It costs no depth precision: that comes from `near`.
const CAMERA_FAR = 100000
const FLOOR_SIZE = 4000
const FOG_NEAR = 500

function readSavedCamera(): SavedCamera | null {
  try {
    const raw = sessionStorage.getItem(CAMERA_KEY)
    return raw ? (JSON.parse(raw) as SavedCamera) : null
  } catch {
    return null
  }
}

const meshHeights = new WeakMap<Float32Array, number>()

/**
 * Height of a baked mesh. Meshes are built z-up and rotated onto the floor,
 * so mesh z is height. Cached per vertex buffer: bounds are recomputed on
 * every engine change, and a bake result's buffer never changes.
 */
function meshHeight(positions: Float32Array): number {
  let height = meshHeights.get(positions)
  if (height === undefined) {
    height = 0
    for (let i = 2; i < positions.length; i += 3) {
      if (positions[i] > height) height = positions[i]
    }
    meshHeights.set(positions, height)
  }
  return height
}

/** Bounding box of everything placed and every bed, in scene coordinates. */
function sceneBounds(placements: ItemPlacement[], beds: Bed[]): Bounds3 | null {
  if (placements.length === 0 && beds.length === 0) return null
  const min: [number, number, number] = [Infinity, 0, Infinity]
  const max: [number, number, number] = [-Infinity, 0, -Infinity]
  for (const { mesh, position, width, depth } of placements) {
    min[0] = Math.min(min[0], position[0] - width / 2)
    max[0] = Math.max(max[0], position[0] + width / 2)
    min[2] = Math.min(min[2], position[2] - depth / 2)
    max[2] = Math.max(max[2], position[2] + depth / 2)
    max[1] = Math.max(max[1], position[1] + meshHeight(mesh.positions))
  }
  for (const { x, z, width, depth } of beds) {
    min[0] = Math.min(min[0], x)
    max[0] = Math.max(max[0], x + width)
    min[2] = Math.min(min[2], z - depth)
    // With its label, in front of it.
    max[2] = Math.max(max[2], z + Math.max(width, depth) * PLATE_LABEL_SHARE * 1.25)
  }
  return { min, max }
}

interface ReviewCanvasProps {
  bakeResults: Map<string, BakeResult>
  baseUnit: number
  /** Whether Preview is showing. The scene is drawn only then. */
  shown: boolean
}

/** What is left out of the export, and how a click changes that. */
interface ExportChoice {
  /** Bins and baseplates unchecked for export. */
  leftOut: ReadonlySet<string>
  /** Check or uncheck one. Absent when there is nothing to choose: only one item. */
  onPick?: (id: string) => void
}

interface SceneProps extends ExportChoice {
  items: ExportItem[]
  bakeResults: Map<string, BakeResult>
  baseUnit: number
  debugColors: boolean
  wireframe: boolean
  colors: CanvasThemeColors
  /** The plates to show in place of the layout, or null to show the layout. */
  plates: PlatePlan | null
}

function ReviewScene({
  items,
  bakeResults,
  debugColors,
  wireframe,
  colors,
  leftOut,
  onPick,
  plates
}: SceneProps): React.JSX.Element {
  const controlsRef = useRef<OrbitControlsImpl>(null)
  const { sidebarRef } = useLayoutEngineContext()
  const camera = useThree((state) => state.camera)
  const size = useThree((state) => state.size)
  const gl = useThree((state) => state.gl)

  const beds = useMemo(
    (): Bed[] =>
      plates
        ? plateCorners(plates.plates.length, plates.bed).map((c) => ({ ...c, ...plates.bed }))
        : [],
    [plates]
  )

  // Each mesh is centered on its own origin; place it at its layout position so the 3D scene
  // mirrors the 2D layout, with a bin raised to stand in the baseplate under it.
  const placements = useMemo(() => {
    const out: ItemPlacement[] = []
    const kinds = new Map(items.map((item) => [item.id, item.kind]))
    if (plates) {
      plates.plates.forEach((parts, i) => {
        for (const part of parts) {
          const mesh = bakeResults.get(part.id)?.mesh
          // Only its height matters to the bounds: a part is inside its bed.
          if (mesh)
            out.push({
              id: part.id,
              kind: kinds.get(part.id) ?? 'bin',
              mesh,
              ...partInScene(part, beds[i]),
              width: 0,
              depth: 0
            })
        }
      })
      return out
    }
    for (const item of items) {
      const { id, kind, center, footprint } = item
      const mesh = bakeResults.get(id)?.mesh
      if (!mesh) continue
      // Editor +y is screen-down; mapping it to +z keeps the arrangement (down in 2D =
      // toward the viewer in 3D).
      out.push({
        id,
        kind,
        mesh,
        position: [center.x, liftOf(item), center.y],
        rotation: UPRIGHT,
        width: footprint.width,
        depth: footprint.depth
      })
    }
    return out
  }, [bakeResults, items, plates, beds])

  const bounds = useMemo(() => sceneBounds(placements, beds), [placements, beds])
  const layoutKey = bounds ? boundsKey(bounds) : null
  // The layout the camera was last framed or restored for.
  const framedKeyRef = useRef<string | null>(null)

  const saveCamera = (): void => {
    if (!controlsRef.current) return
    const cam = controlsRef.current.object
    const target = controlsRef.current.target
    sessionStorage.setItem(
      CAMERA_KEY,
      JSON.stringify({
        layoutKey: framedKeyRef.current,
        pos: [cam.position.x, cam.position.y, cam.position.z],
        target: [target.x, target.y, target.z]
      } satisfies SavedCamera)
    )
  }

  // Shift the projection so the scene centers in the area the sidebar does
  // not cover, instead of the middle of the whole canvas.
  // Width of the canvas the sidebar covers, kept in state for the view offset.
  const measureSidebarInset = useCallback((): number => {
    // Nothing while the outline is hidden: the scene then centers in the whole view.
    return coveredByLeftPanel(sidebarRef.current, gl.domElement.getBoundingClientRect().left)
  }, [sidebarRef, gl])
  const [sidebarInset, setSidebarInset] = useState(0)
  useEffect(() => {
    const sidebar = sidebarRef.current
    if (!sidebar) return
    const measure = (): void => setSidebarInset(measureSidebarInset())
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(sidebar)
    return () => observer.disconnect()
  }, [sidebarRef, measureSidebarInset, size.width, size.height])

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || size.width === 0) return
    camera.setViewOffset(size.width, size.height, -sidebarInset / 2, 0, size.width, size.height)
    camera.updateProjectionMatrix()
  }, [camera, size.width, size.height, sidebarInset])

  // Frame everything whenever the layout changes. A camera the person orbited
  // to is kept for as long as the layout it was saved for is unchanged.
  useEffect(() => {
    const controls = controlsRef.current
    if (!bounds || !layoutKey || !controls || size.width === 0) return
    if (framedKeyRef.current === layoutKey) return
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    framedKeyRef.current = layoutKey

    const saved = readSavedCamera()
    if (saved && saved.layoutKey === layoutKey) {
      camera.position.set(...saved.pos)
      controls.target.set(...saved.target)
    } else {
      // Framed for the room beside the left panel's place whether the outline shows or is
      // hidden: the scene is then only moved over when the outline is shown later, and no end
      // of it goes under the panel.
      const panelRoom = Math.max(0, LEFT_PANEL_ROOM - gl.domElement.getBoundingClientRect().left)
      const visibleAspect = Math.max(size.width - panelRoom, 1) / size.height
      const frame = frameBounds(bounds, camera.fov, visibleAspect)
      camera.position.set(...frame.position)
      controls.target.set(...frame.target)
    }
    controls.update()
  }, [bounds, layoutKey, camera, size.width, size.height, gl])

  // Fog fades the floor into the background. Keep it well behind the model
  // so a large layout, framed from further away, is not fogged itself.
  const reach = bounds ? frameBounds(bounds, 50, 1).distance * 2 : 0
  const fogNear = Math.max(FOG_NEAR, reach)

  const floorSize = Math.max(FLOOR_SIZE, reach * 4)

  const floorCenter = bounds
    ? ([(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[2] + bounds.max[2]) / 2] as const)
    : ([0, 0] as const)

  return (
    <>
      <fog attach="fog" args={[colors.reviewFog, fogNear, fogNear * 1.8]} />
      <ambientLight intensity={0.8} />
      <directionalLight
        position={[6, 10, 6]}
        intensity={1.2}
        castShadow
        shadow-mapSize-height={1024}
        shadow-mapSize-width={1024}
      />
      <directionalLight position={[-4, 8, -4]} intensity={0.6} />
      <directionalLight position={[0, -8, 0]} intensity={0.5} />
      <pointLight position={[-6, -4, -6]} intensity={0.6} />
      <pointLight position={[6, 2, -6]} intensity={0.4} />
      <pointLight position={[0, -6, 4]} intensity={0.4} />
      <OrbitControls
        ref={controlsRef}
        enableDamping
        makeDefault
        onEnd={saveCamera}
        minDistance={5}
        // Many plates reach further than any layout: far enough back to see them all.
        maxDistance={Math.max(MAX_CAMERA_DISTANCE, reach)}
        maxPolarAngle={Math.PI * 0.85}
      />

      {bakeResults.size > 0 ? (
        <BakedItems
          placements={placements}
          debugColors={debugColors}
          wireframe={wireframe}
          itemColors={{ bin: colors.meshColor, baseplate: colors.baseplateColor }}
          leftOut={leftOut}
          onPick={onPick}
        />
      ) : (
        <EmptyState color={colors.emptyState} />
      )}

      {beds.map(({ x, z, width, depth }, i) => (
        <group key={i} position={[x + width / 2, 0, z - depth / 2]}>
          <mesh position={[0, -BED_THICKNESS / 2, 0]} receiveShadow>
            <boxGeometry args={[width, BED_THICKNESS, depth]} />
            <meshStandardMaterial
              color={colors.emptyState}
              roughness={1}
              onBeforeCompile={withoutAmbientReflection}
            />
          </mesh>
          <PlateLabel
            text={`Plate ${i + 1}`}
            height={Math.max(width, depth) * PLATE_LABEL_SHARE}
            front={depth / 2}
          />
        </group>
      ))}

      <mesh
        rotation={UPRIGHT}
        position={[floorCenter[0], beds.length > 0 ? -BED_THICKNESS : -0.1, floorCenter[1]]}
        receiveShadow
      >
        <planeGeometry args={[floorSize, floorSize]} />
        <meshStandardMaterial
          color={colors.reviewFloor}
          roughness={1}
          onBeforeCompile={withoutAmbientReflection}
        />
      </mesh>
    </>
  )
}

/**
 * A plate's name, lying in front of its bed. Drawn as a picture: text over the 3D view would
 * cover the bins. The sidebar lists the plates for a screen reader.
 */
function PlateLabel({
  text,
  height,
  front
}: {
  text: string
  height: number
  /** Where the bed's front edge is, along z from its middle. */
  front: number
}): React.JSX.Element {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.height = 64
    const font = '500 44px system-ui, sans-serif'
    const measuring = canvas.getContext('2d')!
    measuring.font = font
    canvas.width = Math.ceil(measuring.measureText(text).width) + 8
    // Setting the width cleared the canvas and what was set on it.
    const context = canvas.getContext('2d')!
    context.font = font
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    // Mid gray, to read on the light floor and the dark one.
    context.fillStyle = '#808692'
    context.fillText(text, canvas.width / 2, canvas.height / 2)
    const drawn = new THREE.CanvasTexture(canvas)
    drawn.colorSpace = THREE.SRGBColorSpace
    drawn.anisotropy = 8
    return { texture: drawn, aspect: canvas.width / canvas.height }
  }, [text])
  useEffect(() => () => texture.dispose(), [texture])

  return (
    <mesh rotation={UPRIGHT} position={[0, 0, front + height * 0.75]} raycast={() => null}>
      <planeGeometry args={[height * aspect, height]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} fog={false} />
    </mesh>
  )
}

/**
 * While the view is held still, draws one frame each time what it shows changes, such as from
 * the layout to the plates, and each time its size does, which empties it.
 */
function DrawOnChange(): null {
  // Also renders this again when the size changes.
  const { advance } = useThree()
  // On every render: the plates, the checked bins and the colors all come with one of
  // ReviewCanvas. Orbiting and pointing at a bin don't, and show once the export is done.
  useEffect(() => advance(performance.now()))
  return null
}

function BakedItems({
  placements,
  debugColors,
  wireframe,
  itemColors,
  leftOut,
  onPick
}: ExportChoice & {
  placements: ItemPlacement[]
  debugColors: boolean
  wireframe: boolean
  itemColors: Record<ExportItem['kind'], string>
}): React.JSX.Element {
  return (
    <>
      {placements.map(({ id, kind, mesh, position, rotation }) => (
        <BakedMeshPreview
          key={id}
          mesh={mesh}
          // What is left out of the export is drawn gray and see-through, in one flat color.
          debugColors={debugColors && !leftOut.has(id)}
          wireframe={wireframe}
          meshColor={leftOut.has(id) ? leftOutColor(itemColors[kind]) : itemColors[kind]}
          glowColor={itemColors[kind]}
          checked={!leftOut.has(id)}
          position={position}
          rotation={rotation}
          onPick={onPick && (() => onPick(id))}
        />
      ))}
    </>
  )
}

function BakedMeshPreview({
  mesh,
  debugColors,
  wireframe,
  meshColor,
  glowColor,
  checked,
  position,
  rotation,
  onPick
}: {
  mesh: BakedMeshData
  debugColors: boolean
  wireframe: boolean
  meshColor: string
  /** The color the bin glows in: see `glowIntensity`. */
  glowColor: string
  /** Whether the bin is checked for export. One that is not is drawn see-through. */
  checked: boolean
  position: [number, number, number]
  rotation: [number, number, number]
  /** Called when the bin is clicked. Without it the bin cannot be clicked. */
  onPick?: () => void
}): React.JSX.Element {
  const hasColors = mesh.colors && mesh.colors.length > 0
  const useColors = hasColors && debugColors
  const [hovered, setHovered] = useState(false)
  // A pointing hand over a bin that can be clicked. It goes back when the bin goes.
  useCursor(hovered && onPick !== undefined)

  // See-through bins are drawn one whole bin at a time, the furthest first, so a nearer one
  // is blended over the ones behind it. Each bin's three passes take their place in that
  // order from how far the bin is from the camera, measured again on every frame.
  const depthPass = useRef<THREE.Mesh>(null)
  const surface = useRef<THREE.Mesh>(null)
  const wires = useRef<THREE.Mesh>(null)
  useFrame(({ camera }) => {
    const [x, y, z] = position
    const order = checked
      ? 0
      : -Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z)
    if (depthPass.current) depthPass.current.renderOrder = order
    if (surface.current) surface.current.renderOrder = checked ? 0 : order + 0.25
    if (wires.current) wires.current.renderOrder = checked ? 0 : order + 0.5
  })

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
    geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
    if (hasColors) {
      geo.setAttribute('color', new THREE.BufferAttribute(mesh.colors, 3))
    }
    return geo
  }, [mesh.positions, mesh.indices, mesh.normals, mesh.colors, hasColors])
  // Passed to the meshes as a prop, so nothing else frees it on the GPU.
  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <group
      rotation={rotation}
      position={position}
      onClick={
        onPick &&
        ((event) => {
          // Only the nearest bin under the pointer takes the click. Without this the click
          // would reach every bin behind it too.
          event.stopPropagation()
          // `delta` is how far the pointer moved while pressed: further is an orbit.
          if (isClick(event.delta)) onPick()
        })
      }
      onPointerOver={
        onPick &&
        ((event) => {
          event.stopPropagation()
          setHovered(true)
        })
      }
      onPointerOut={onPick && (() => setHovered(false))}
    >
      {!checked && (
        // A see-through bin shows only its own nearest surface: this draws no color, only
        // depth, so the walls and pockets behind that surface are not blended in over each
        // other. It is drawn with the see-through things, after everything solid, or it
        // would hide the floor and the solid bins behind this one.
        <mesh ref={depthPass} geometry={geometry} raycast={() => null}>
          <meshBasicMaterial colorWrite={false} transparent />
        </mesh>
      )}
      <mesh ref={surface} geometry={geometry} castShadow={checked}>
        <meshStandardMaterial
          key={`${useColors ? 'vc' : 'solid'}-${checked ? 'opaque' : 'see-through'}`}
          vertexColors={useColors}
          color={useColors ? undefined : meshColor}
          transparent={!checked}
          opacity={checked ? 1 : LEFT_OUT_OPACITY}
          emissive={glowColor}
          // Debug colors are there to be read as they are, so nothing is added over them.
          emissiveIntensity={
            useColors ? 0 : glowIntensity({ checked, hovered: hovered && onPick !== undefined })
          }
          metalness={0.15}
          roughness={0.35}
          side={THREE.FrontSide}
          onBeforeCompile={withoutAmbientReflection}
        />
      </mesh>
      {wireframe && (
        // The solid mesh above answers the pointer; the overlay would only repeat its hits.
        <mesh ref={wires} geometry={geometry} raycast={() => null}>
          <meshBasicMaterial wireframe color="#000000" opacity={0.08} transparent depthTest />
        </mesh>
      )}
    </group>
  )
}

function EmptyState({ color }: { color: string }): React.JSX.Element {
  return (
    <mesh position={[0, 10, 0]}>
      <boxGeometry args={[20, 20, 20]} />
      <meshStandardMaterial
        color={color}
        wireframe
        opacity={0.3}
        transparent
        onBeforeCompile={withoutAmbientReflection}
      />
    </mesh>
  )
}

export default function ReviewCanvas({
  bakeResults,
  baseUnit,
  shown
}: ReviewCanvasProps): React.JSX.Element {
  const { debugColors, wireframe } = useReviewPrefs()
  const { resolvedTheme } = useTheme()
  const colors = resolveColors(resolvedTheme)
  const { items, chosen, setChecked, view, plates } = useExport()
  const shownPlates = view === 'plates' ? plates : null

  const leftOut = useMemo(() => {
    const checked = new Set(chosen.map(({ id }) => id))
    return new Set(items.filter(({ id }) => !checked.has(id)).map(({ id }) => id))
  }, [items, chosen])
  // A press that closes the Export popover is only that: it does not also pick what is under it.
  const [exportMenuOpen] = useExportMenuOpen()
  const exporting = useExporting()
  const pressedWithMenuOpen = useRef(false)
  // With one item there is nothing to choose, as in the sidebar, which shows no checkbox. One
  // unchecked on a plate would be gone from the view, with nothing to click to bring it back.
  const onPick =
    items.length > 1 && !shownPlates
      ? (id: string): void => {
          if (!pressedWithMenuOpen.current) setChecked(id, leftOut.has(id))
        }
      : undefined

  return (
    <div
      style={{ width: '100%', height: '100%' }}
      // Capture, so this runs before the popover closes on the same press.
      onPointerDownCapture={() => {
        pressedWithMenuOpen.current = exportMenuOpen
        // The popover closes itself only once it listens for presses outside it, which on a busy
        // machine is a while after it shows. A press before that would do nothing at all.
        if (exportMenuOpen) pressExportMenuAway()
      }}
    >
      <Canvas
        // Hidden, the canvas has nothing to pace it: without a GPU, frames queue up faster than
        // they are drawn, and the window then waits for all of them. A 3MF file is compressed in
        // hundreds of small steps, and each would wait for a frame.
        frameloop={shown && !exporting ? 'always' : 'never'}
        shadows={{ type: THREE.PCFShadowMap }}
        camera={{ position: [60, 60, 100], fov: 50, near: 0.1, far: CAMERA_FAR }}
        dpr={[1, 1.75]}
        style={{ width: '100%', height: '100%' }}
        gl={{ antialias: true }}
      >
        <Suspense fallback={null}>
          <color attach="background" args={[colors.reviewBg]} />
          <ReviewScene
            items={items}
            bakeResults={bakeResults}
            baseUnit={baseUnit}
            debugColors={debugColors}
            wireframe={wireframe}
            colors={colors}
            leftOut={leftOut}
            onPick={onPick}
            plates={shownPlates}
          />
          {shown && exporting && <DrawOnChange />}
        </Suspense>
      </Canvas>
    </div>
  )
}
