// Steam draws its UI in popup windows, so a stylesheet has to be added to each one.
export function injectSteamStyle(id: string, css: string): () => void {
  const manager = (window as any).g_PopupManager;
  const documents = (): Document[] =>
    Array.from(manager?.GetPopups() ?? [], (popup: any) => popup.window?.document).filter(Boolean);
  const add = (target?: Document) => {
    if (!target || target.getElementById(id)) return;
    const style = target.createElement("style");
    style.id = id;
    style.textContent = css;
    target.head.append(style);
  };
  const remove = () => documents().forEach((target) => target.getElementById(id)?.remove());
  remove();
  documents().forEach(add);
  const created = manager?.AddPopupCreatedCallback((popup: any) => add(popup.window?.document));
  return () => {
    created?.Unregister();
    remove();
  };
}
