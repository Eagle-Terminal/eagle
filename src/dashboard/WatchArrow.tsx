export function WatchArrow({ direction }: { direction: 'left' | 'right' | 'up' | 'down' }) {
  return <svg className="market-watch-arrow" data-direction={direction} viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3.5 8h8m-4-4 4 4-4 4" />
  </svg>;
}
