import { Currents } from "../components/Currents";
import { Footer } from "../components/Footer";
import { Hero } from "../components/Hero";
import { Seo } from "../components/Seo";
import { HOME_DESCRIPTION, HOME_OG_DESCRIPTION, HOME_TITLE } from "../seo";

export function Landing() {
	return (
		<div className="relative flex min-h-[100svh] flex-col overflow-clip">
			<Seo title={HOME_TITLE} description={HOME_DESCRIPTION} ogDescription={HOME_OG_DESCRIPTION} path="/" />
			<Currents />
			<Hero />
			<Footer />
		</div>
	);
}
