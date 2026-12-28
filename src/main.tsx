import { createApp } from "vue";
import App from "./App";
import { registerPwa } from "./lib/pwa";
import "./index.css";

const app = createApp(App);
app.mount("#app");
registerPwa();
