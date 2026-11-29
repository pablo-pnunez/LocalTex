import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient, authApi } from "@localtex/api-client";
import "./styles.css";
import "./lib/theme.js"; // aplica el tema guardado antes de pintar nada
import { queryClient } from "./lib/query-client.js";
import { useAuthStore } from "./state/auth-store.js";
import { App } from "./App.js";

configureApiClient({
  baseUrl: import.meta.env.VITE_API_URL,
  collabUrl: import.meta.env.VITE_COLLAB_URL,
  onSessionExpired: () => useAuthStore.getState().setUser(null)
});

// Antes de montar React, intenta recuperar la sesión a partir de la cookie
// de refresh httpOnly, para no mostrar un parpadeo de "no autenticado".
void authApi.bootstrapSession().then((user) => {
  useAuthStore.getState().setUser(user);

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </React.StrictMode>
  );
});
