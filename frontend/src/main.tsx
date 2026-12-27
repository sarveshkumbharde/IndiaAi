import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { store } from "./app/store";
import { Login } from "./features/auth/Login";
import { user } from "./features/auth/session";
import { Dashboard } from "./app/Dashboard";
import "./styles/global.css";
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>{user ? <Dashboard /> : <Login />}</Provider>,
);
