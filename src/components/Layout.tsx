import { Link, Outlet, useLocation } from 'react-router-dom';

export default function Layout() {
  const { pathname } = useLocation();
  return (
    <div className="wrap">
      <header className="bar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ₹
          </span>
          Trip Kitty
        </Link>
        <span className="grow" />
        {pathname !== '/' && (
          <Link to="/" className="back">
            ← All trips
          </Link>
        )}
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
