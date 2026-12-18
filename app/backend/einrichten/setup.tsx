"use client";
import { useState } from "react";
export default function Setup() {
  const [error, setError] = useState("");
  return (
    <main className="backend-login">
      <section className="login-panel">
        <p className="eyebrow">PRINTCENTER · EINMALIGE EINRICHTUNG</p>
        <h1>Admin-Passwort festlegen</h1>
        <p className="login-copy">
          Nur für den Eigentümer. Die bisherige Login-Adresse bleibt bestehen.
        </p>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const password = data.get("password");
            if (password !== data.get("repeat"))
              return setError("Die Passwörter stimmen nicht überein.");
            try {
              const res = await fetch("/api/setup", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
              });
              if (!res.ok) return setError((await res.json()).error);
              window.location.replace("/backend");
            } catch {
              setError("Einrichtung nicht möglich. Bitte erneut versuchen.");
            }
          }}
        >
          <label>
            Neues Passwort (mindestens 12 Zeichen)
            <input
              required
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={256}
            />
          </label>
          <label>
            Passwort wiederholen
            <input
              required
              name="repeat"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={256}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary-button">Passwort speichern</button>
        </form>
      </section>
    </main>
  );
}
