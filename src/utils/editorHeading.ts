/**
 * The heading of the kit or the instrument that is open. The focus goes to it when a window has
 * added everything, because the button that opened the window may be gone.
 */
export const editorHeading = () => document.querySelector<HTMLElement>('[data-editor-heading]');
