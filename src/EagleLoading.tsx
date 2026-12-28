// Keep in sync with the bootstrap markup and critical CSS in index.html.
export function EagleLoading() {
  return <div className="eagle-loading" role="status" aria-label="Loading Eagle">
    <img src="/assets/eagle.png" alt="" />
  </div>;
}
