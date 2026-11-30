/* Earlier suites and earlier runs leave their pages animating on the shared
   listener. Close them so a suite measures only the page it opens, and close
   that page afterwards so the next suite starts clean too. */
const siteOrigin = 'http://127.0.0.1:8000';

export const closeTab = (port, id) =>
  fetch(`http://127.0.0.1:${port}/json/close/${id}`).catch(() => {});

export async function closeSiteTabs(port, origin = siteOrigin) {
  const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
    .filter((tab) => tab.type === 'page' && tab.url.startsWith(origin + '/'));
  await Promise.all(pages.map((tab) => closeTab(port, tab.id)));
}
