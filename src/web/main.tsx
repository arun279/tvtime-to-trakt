import { render } from "preact";
import "./styles/tokens.css";

function App() {
  return <h1>Move your TV Time history to Trakt</h1>;
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
