import { render } from "preact";

import { PopupApp } from "./popup-app.tsx";
import "./styles.css";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Popup root is missing");
render(<PopupApp />, root);
