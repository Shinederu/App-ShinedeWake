import { createApp } from "vue";
import App from "./App";
import { authClient } from "./lib/authClient";
import { registerPwa } from "./lib/pwa";
import "./index.css";

const app = createApp(App);
app.onUnmount(authClient.trackActivity());
app.mount("#app");
registerPwa();
