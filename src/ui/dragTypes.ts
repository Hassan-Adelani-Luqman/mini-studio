/** Custom drag-and-drop payload types between the inspector libraries and the timeline. */
export const ELEMENT_DRAG_TYPE = 'application/x-mini-studio-element';
export const ASSET_DRAG_TYPE = 'application/x-mini-studio-asset';

export function hasDragType(event: { dataTransfer: DataTransfer | null }, type: string): boolean {
  return Boolean(event.dataTransfer?.types.includes(type));
}
