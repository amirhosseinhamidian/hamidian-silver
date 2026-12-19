let scheduled: { route: string } | undefined;

export function refreshCampaignRoute(refresh: () => void) {
  const route = window.location.pathname + window.location.search;
  if (scheduled?.route === route) return;
  const request = { route };
  scheduled = request;
  // A single transition can expire the landing and both shell placements together.
  window.setTimeout(() => {
    if (scheduled !== request) return;
    scheduled = undefined;
    if (window.location.pathname + window.location.search === route) refresh();
  }, 50);
}
