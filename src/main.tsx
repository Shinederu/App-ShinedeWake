import { createApp } from "vue";
import App from "./App";
import { registerPwa } from "./lib/pwa";
import "./index.css";

createApp(App).mount("#app");
registerPwa();
