import { render } from "preact";
import { App } from "./app";
import "./styles/tokens.css";
import "./styles/components.css";
import { initTheme } from "./theme";

initTheme();

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
