import { defineComponent, ref, type PropType } from "vue";

export const LoginPanel = defineComponent({
  props: {
    isBusy: Boolean,
    error: String as PropType<string | null>,
    onLogin: { type: Function as PropType<(username: string, password: string) => Promise<void>>, required: true },
  },
  setup(props) {
    const username = ref("");
    const password = ref("");
    const submit = async (event: Event) => {
      event.preventDefault();
      if (props.isBusy) return;
      await props.onLogin(username.value.trim(), password.value);
      password.value = "";
    };

    return () => (
    <section class="panel login-panel">
      <div class="eyebrow">Connexion</div>
      <h1>ShinedeWake</h1>
      <p class="lede">Compte Shinederu requis.</p>

      <form class="login-form" onSubmit={submit}>
        <label>
          <span>Identifiant</span>
          <input
            type="text"
            autocomplete="username"
            placeholder="Pseudo ou email"
            v-model={username.value} required
            disabled={props.isBusy}
          />
        </label>

        <label>
          <span>Mot de passe</span>
          <input
            type="password"
            autocomplete="current-password"
            placeholder="Mot de passe"
            v-model={password.value} required
            disabled={props.isBusy}
          />
        </label>

        <button type="submit" class="primary-button wide-button" disabled={props.isBusy}>
          {props.isBusy ? "Connexion..." : "Se connecter"}
        </button>
      </form>

      {props.error ? <p class="notice error">{props.error}</p> : null}
    </section>
    );
  },
});
