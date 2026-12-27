import { useState } from "react";
import { api } from "../../api/queries";
import { post } from "../../api/client";
import { Brand } from "../../components/Brand";
const roles = ["Customer", "Restaurant", "Rider", "Admin"];
export function Login() {
  const [selected, set] = useState("Customer"),
    [error, fail] = useState("");
  const { data, isError } = api.useAccountsQuery();
  const options = data?.accounts.filter(a => a.role === selected.toUpperCase()) ?? [];
  return (
    <main className="login">
      <section>
        <Brand />
        <h1>
          One city.
          <br />
          Every delivery.
        </h1>
        <p>Choose a workspace to open the live demo.</p>
        <div className="workspace-note">
          <strong>{selected}</strong>
          <p>{({
            Customer: "Order a meal and follow your rider from pickup to your door.",
            Restaurant: "Confirm paid orders and let dispatch know when food is ready.",
            Rider: "Accept nearby offers and share your progress on the map.",
            Admin: "Watch the fleet, check capacity and review each assignment.",
          } as Record<string, string>)[selected]}</p>
        </div>
      </section>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const a = await post("login", {
              role: selected.toUpperCase(),
              account_id: new FormData(e.currentTarget).get("account"),
              password: new FormData(e.currentTarget).get("password"),
            });
            sessionStorage.setItem("actor", JSON.stringify(a));
            location.reload();
          } catch {
            fail("Check your demo password and ensure demo access is enabled.");
          }
        }}
      >
        <h2>Sign in</h2>
        <div className="grid grid-cols-2 gap-2 my-5">
          {roles.map((r) => (
            <button
              key={r}
              type="button"
              className={r === selected ? "" : "light"}
              aria-pressed={r === selected}
              onClick={() => set(r)}
            >
              {r}
            </button>
          ))}
        </div>
        <label>
          {selected} account
          <select key={selected} required name="account">
            {options.map((a, i) => (
              <option key={a.id} value={a.id}>{String(i + 1).padStart(2, "0")} · {a.name}</option>
            ))}
          </select>
        </label>
        {isError && <p role="alert">Demo accounts unavailable. Check the API and ENABLE_DEMO.</p>}
        <label>
          Demo password
          <input
            type="password"
            name="password"
            required
            autoComplete="current-password"
          />
        </label>
        <button className="w-full" disabled={!options.length}>
          Open {selected.toLowerCase()} workspace →
        </button>
        <p role="alert">{error}</p>
      </form>
    </main>
  );
}
