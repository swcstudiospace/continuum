import { Outlet, useLocation } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { Nav } from "./components/Nav";

/* Dev-only preview of the 1200×630 social card. */
const OgCard = lazy(() => import("./routes/OgCard").then(m => ({ default: m.OgCard })));

export function App() {
	const { pathname } = useLocation();
	const ogArtboard = import.meta.env.DEV && pathname === "/og";

	if (ogArtboard) {
		return (
			<Suspense fallback={null}>
				<OgCard />
			</Suspense>
		);
	}

	return (
		<>
			<Nav />
			<main id="main">
				<Outlet />
			</main>
		</>
	);
}
