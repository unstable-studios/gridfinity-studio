/** Reads SVG files as the worker does, with Manifold to cut one outline out of another. */
import Module from 'manifold-3d'
import { cutOutWith } from '../cut-out'
import { readSvg as read, type StepBudget, type SvgReading } from '../svg-drawing'

const M = await Module()
M.setup()
export const cutOut = cutOutWith(M)

export const readSvg = (text: string, budget?: StepBudget): SvgReading => read(text, cutOut, budget)
