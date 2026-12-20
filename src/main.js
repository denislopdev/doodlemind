import { DoodleMindApp } from "./app.js";

const app = new DoodleMindApp();
app.start().catch((err) => {
  console.error(err);
  const toast = document.getElementById("toast");
  if (toast) {
    toast.textContent = "DoodleMind could not start. " + (err && err.message ? err.message : "");
    toast.classList.add("is-on");
  }
});
