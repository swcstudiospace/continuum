import { createRootRoute, createRoute, createRouter, type RouterHistory } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { App } from "./App";
import { NotFound } from "./routes/docs/NotFound";
import { Landing } from "./routes/Landing";

const DocsRoute = lazy(() => import("./routes/Docs").then(m => ({ default: m.DocsRoute })));

/* Top-level fallback for the docs shell. Keeps the nav visible while
   the docs bundle is in flight; the content slot inside DocsRoute has
   its own per-group Suspense once the shell mounts. */
function DocsShellFallback() {
	return (
		<div className="pt-24 pb-32" aria-busy="true">
			<div className="mx-auto max-w-[1280px] px-5 sm:px-8">
				<div className="h-4 w-40 bg-[var(--bg-elev)]" />
				<div className="mt-6 h-9 w-80 bg-[var(--bg-elev)]" />
				<div className="mt-10 space-y-3">
					<div className="h-4 w-full max-w-[66ch] bg-[var(--bg-elev)]" />
					<div className="h-4 w-4/5 max-w-[60ch] bg-[var(--bg-elev)]" />
					<div className="h-4 w-3/5 max-w-[48ch] bg-[var(--bg-elev)]" />
				</div>
			</div>
		</div>
	);
}

function Docs() {
	return (
		<Suspense fallback={<DocsShellFallback />}>
			<DocsRoute />
		</Suspense>
	);
}

const rootRoute = createRootRoute({ component: App, notFoundComponent: () => <NotFound standalone /> });

const routeTree = rootRoute.addChildren([
	createRoute({ getParentRoute: () => rootRoute, path: "/", component: Landing }),
	createRoute({ getParentRoute: () => rootRoute, path: "docs", component: Docs }),
	createRoute({ getParentRoute: () => rootRoute, path: "docs/$", component: Docs }),
]);

/** The site's router: browser history by default, a memory history when prerendering. */
export function createSiteRouter(history?: RouterHistory) {
	return createRouter({
		routeTree,
		history,
		basepath: import.meta.env.BASE_URL,
		trailingSlash: "preserve",
		scrollRestoration: true,
	});
}
