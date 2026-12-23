/**
 * SVG files as drawing and CAD programs write them, for tests. The geometry is made up; each
 * has the elements, attributes, units and number style of the source it names.
 *
 * All but `SHAPER` are the same part: a plate 60 × 40 mm with 5 mm corners and a 12 mm hole in
 * the middle, every line and arc an element of its own.
 */

/**
 * LibreCAD's SVG export: a group for each layer, unfilled, in the drawing's own unit to 8
 * decimals. The second layer is frozen.
 * https://github.com/LibreCAD/LibreCAD/blob/947d616173b6f0d674a72ba9c51b9f079083fdfa/librecad/src/lib/generators/makercamsvg/lc_makercamsvg.cpp
 */
export const LIBRECAD = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:lc="https://librecad.org" xmlns:xlink="http://www.w3.org/1999/xlink" width="60mm" height="40mm" viewBox="0 0 60 40">
<g lc:layername="0" lc:is_locked="false" lc:is_construction="false" fill="none" stroke="black" stroke-width="0.1">
<line x1="5" y1="40" x2="55" y2="40"/>
<line x1="60" y1="35" x2="60" y2="5"/>
<line x1="55" y1="0" x2="5" y2="0"/>
<line x1="0" y1="5" x2="0" y2="35"/>
<path d="M0,35 A5,5 0 0,0 5,40 "/>
<path d="M55,40 A5,5 0 0,0 60,35.00000001 "/>
<path d="M60,5 A5,5 0 0,0 55,0 "/>
<path d="M5,0 A5,5 0 0,0 0,5 "/>
<circle cx="30" cy="20" r="6"/>
</g>
<g lc:layername="notes" lc:is_locked="false" lc:is_construction="false" style="display: none;" fill="none" stroke="black" stroke-width="0.1">
<line x1="0" y1="20" x2="60" y2="20"/>
</g>
</svg>`

/**
 * A Fusion sketch as the SketchToCut add-in writes it: a path for each line and arc, in inches
 * to 4 decimals, and a second group for marks that are not cut.
 * https://github.com/Funkenjaeger/SketchToCut/blob/572d71e0504ae89287983803a9a459cdf28a5fb0/core/svg.py
 */
export const FUSION_SKETCH = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="2.3622in" height="1.5748in" viewBox="0 0 2.3622 1.5748">
<g fill="none" stroke="black" stroke-width="0.01" stroke-linecap="round" stroke-linejoin="round">
<path d="M 0.1969 1.5748 L 2.1654 1.5748" />
<path d="M 2.3622 1.378 L 2.3622 0.1969" />
<path d="M 2.1654 0 L 0.1969 0" />
<path d="M 0 0.1969 L 0 1.378" />
<path d="M 0 1.378 A 0.1969 0.1969 0 0 0 0.1969 1.5748" />
<path d="M 2.1654 1.5748 A 0.1969 0.1969 0 0 0 2.3622 1.378" />
<path d="M 2.3622 0.1969 A 0.1969 0.1969 0 0 0 2.1654 0" />
<path d="M 0.1969 0 A 0.1969 0.1969 0 0 0 0 0.1969" />
<circle cx="1.1811" cy="0.7874" r="0.2362" />
</g>
<g class="fiducial" fill="none" stroke="red" stroke-width="0.01" stroke-linecap="round" stroke-linejoin="round">
<text x="0.4" y="0.4" font-size="0.2" text-anchor="middle" dominant-baseline="central" fill="red" stroke="none">A</text>
</g>
</svg>`

/**
 * Illustrator's SVG export: classes for looks, coordinates to 1 decimal, relative curves, and
 * a \`viewBox\` but no size. Its units are points, so this is 60 × 40 mm at 72 to the inch.
 * https://github.com/ft-interactive/visual-vocabulary/blob/d65c09f1c864d71618f28e1a8b34c0478beea7b9/icons/fan.svg
 */
export const ILLUSTRATOR = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 19.2.1, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<svg version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px"
	 viewBox="0 0 170.1 113.4" style="enable-background:new 0 0 170.1 113.4;" xml:space="preserve">
<style type="text/css">
	.st0{fill:none;stroke:#000000;stroke-miterlimit:10;}
</style>
<line class="st0" x1="14.2" y1="113.4" x2="155.9" y2="113.4"/>
<polyline class="st0" points="170.1,99.2 170.1,56.7 170.1,14.2 "/>
<line class="st0" x1="155.9" y1="0" x2="14.2" y2="0"/>
<line class="st0" x1="0" y1="14.2" x2="0" y2="99.2"/>
<path class="st0" d="M0,99.2c0,7.8,6.4,14.2,14.2,14.2"/>
<path class="st0" d="M155.9,113.4c7.8,0,14.1-6.4,14.1-14.2"/>
<path class="st0" d="M170.1,14.2c0-7.8-6.4-14.2-14.2-14.2"/>
<path class="st0" d="M14.2,0C6.4,0,0,6.4,0,14.2"/>
<circle class="st0" cx="85.1" cy="56.7" r="17"/>
</svg>`

/**
 * Inkscape's own format: layers that are moved groups, long inline styles, and relative paths.
 * https://github.com/logcabin/logcabin/blob/ee6c55ae9744b82b451becd9707d26c7c1b6bbfb/logo/lasercut.svg
 */
const INKSCAPE_LINE =
  'style="fill:none;stroke:#d7191c;stroke-width:0.125;stroke-linecap:butt;stroke-linejoin:round;stroke-miterlimit:4;stroke-opacity:1;stroke-dasharray:none" inkscape:connector-curvature="0"'
export const INKSCAPE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg xmlns:svg="http://www.w3.org/2000/svg" xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1" id="svg8" sodipodi:docname="plate.svg">
  <defs id="defs2" />
  <sodipodi:namedview id="base" pagecolor="#ffffff" inkscape:document-units="mm" showgrid="false" />
  <g inkscape:label="Layer 1" inkscape:groupmode="layer" id="layer1" transform="translate(12.5,-80.25)">
    <path ${INKSCAPE_LINE} d="m 25.000001,140.25 50,0" id="path10" />
    <path ${INKSCAPE_LINE} d="m 80,135.25 0,-30" id="path11" />
    <path ${INKSCAPE_LINE} d="m 75,100.25 -50,0" id="path12" />
    <path ${INKSCAPE_LINE} d="m 20,105.25 0,30.000002" id="path13" />
    <path ${INKSCAPE_LINE} d="m 20,135.25 c 0,2.761424 2.238576,5 5,5" id="path14" />
    <path ${INKSCAPE_LINE} d="m 75,140.25 a 5,5 0 0 0 5,-5" id="path15" />
    <path ${INKSCAPE_LINE} d="m 80,105.25 a 5,5 0 0 0 -5,-5" id="path16" transform="translate(5.3935844e-6,0)" />
    <path ${INKSCAPE_LINE} d="m 25,100.25 a 5,5 0 0 0 -5,5" id="path17" />
    <circle style="fill:none;stroke:#2b83ba;stroke-width:0.125" id="path18" cx="50" cy="120.25" r="6" />
  </g>
</svg>`

/**
 * Fusion's Shaper Origin add-in: the outside of a part is black, a hole through it white with a
 * line, and a pocket in it gray, each a closed path of its own, in cm with y upward. Here the
 * plate has two holes and a pocket.
 * https://github.com/Makerr-Studio/CentrifugalDustSeparator-/blob/8bfddef9fb54745dc50d8c6411174871ffdc0621/MK2_EU/Shaper/MK2_EU_baseplate.svg
 */
export const SHAPER = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Fusion 360, Shaper Origin Export Add-In, Version 1.7.0  -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:shaper="http://www.shapertools.com/namespaces/shaper" shaper:fusionaddin="version:1.7.0" width="6cm" height="4cm" version="1.1" x="0cm" y="0cm" viewBox="0 0 6 4" enable-background="new 0 0 6 4" xml:space="preserve"><path d="M-3,-1.5 A0.5,0.5 180 0,1 -2.5,-2 L2.5,-2 A0.5,0.5 270 0,1 3,-1.5 L3,1.5 A0.5,0.5 0 0,1 2.5,2 L-2.5,2 A0.5,0.5 90 0,1 -3,1.5z" transform="matrix(1,0,0,-1,3,2)" fill="rgb(0,0,0)" shaper:cutDepth="1.8cm" stroke-linecap="round" stroke-linejoin="round" /><path d="M-0.4,0 a0.4,0.4 0 1,0 0.8,0 a0.4,0.4 0 1,0 -0.8,0z" transform="matrix(1,0,0,-1,3,2)" fill="rgb(172,172,172)" fill-rule="nonzero" shaper:cutDepth="1.3cm" stroke-linecap="round" stroke-linejoin="round" /><path d="M-2.2,0 a0.4,0.4 0 1,1 0.8,0 a0.4,0.4 0 1,1 -0.8,0z" transform="matrix(1,0,0,-1,3,2)" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="0.0010cm" stroke-linecap="round" stroke-linejoin="round" shaper:cutDepth="1.8cm" /><path d="M1.4,0 a0.4,0.4 0 1,1 0.8,0 a0.4,0.4 0 1,1 -0.8,0z" transform="matrix(1,0,0,-1,3,2)" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="0.0010cm" stroke-linecap="round" stroke-linejoin="round" shaper:cutDepth="1.8cm" /></svg>`
