import { configureStore } from "@reduxjs/toolkit";
import { api } from "../api/queries";
export const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer },
  middleware: (m) => m().concat(api.middleware),
});
