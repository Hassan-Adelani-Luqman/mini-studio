/** Set while the keybind recorder is capturing, so no other key handling runs. */
let recording = false;

export function isRecordingKeybind(): boolean {
  return recording;
}

export function setRecordingKeybind(value: boolean): void {
  recording = value;
}
