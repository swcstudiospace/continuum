// Dies like a CLI-hosted worker whose entry failed to load: through `fatal()`, before the ready report.
import { fatal } from "@swcstudio/continuum-utils/postmortem";

void fatal(new Error("Cannot find module './gone'"));
