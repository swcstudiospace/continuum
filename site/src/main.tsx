import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import "./styles.css";
import { createSiteRouter } from "./router";

const root = document.getElementById("root")!;
const router = createSiteRouter();
const app = (
	<StrictMode>
		<RouterProvider router={router} />
	</StrictMode>
);

/* Dev serves the bare template (no prerendered markup), so mount fresh;
   production hydrates the static HTML emitted by scripts/prerender.ts. */
if (import.meta.env.DEV) {
	createRoot(root).render(app);
} else {
	/* The prerender renders the router without Suspense boundaries of its own.
	   Marking the client router as server-rendered gives hydration the same tree,
	   and the matches load first so the first render already has them. */
	router.ssr = { manifest: undefined };
	router.load().then(() => hydrateRoot(root, app));
}
