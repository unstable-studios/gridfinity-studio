/** "leaves a thin wall" -> "Leaves a thin wall." */
export function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}
