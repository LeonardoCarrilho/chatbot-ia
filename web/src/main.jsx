import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import Triagem from "./Triagem.jsx";
import "./index.css";

// Duas telas, escolhidas pelo endereço: "#triagem" abre a triagem; o resto, o chat.
function Raiz() {
  const [rota, setRota] = useState(location.hash);
  useEffect(() => {
    const mudar = () => setRota(location.hash);
    addEventListener("hashchange", mudar);
    return () => removeEventListener("hashchange", mudar);
  }, []);
  return rota === "#triagem" ? <Triagem /> : <App />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Raiz />
  </StrictMode>
);
