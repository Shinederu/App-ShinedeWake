import { defineComponent, type PropType } from "vue";
import { AuthField, AuthForm, useAuthForm } from "@shinederu/auth-vue";
import { authClient } from "@/lib/authClient";

type Login = ReturnType<typeof useAuthForm>["login"];

export const LoginPanel = defineComponent({
  props: {
    isBusy: Boolean,
    error: String as PropType<string | null>,
    onLogin: { type: Function as PropType<(login: Login) => Promise<void>>, required: true },
  },
  setup(props) {
    const { username, password, login } = useAuthForm(authClient);

    return () => (
    <section class="panel login-panel">
      <div class="eyebrow">Connexion</div>
      <h1>ShinedeWake</h1>
      <p class="lede">Compte Shinederu requis.</p>

      <AuthForm class="login-form" onSubmit={() => props.onLogin(login)} pending={props.isBusy}>
        <label>
          <span>Identifiant</span>
          <AuthField kind="username" placeholder="Pseudo ou email" v-model={username.value} disabled={props.isBusy} />
        </label>

        <label>
          <span>Mot de passe</span>
          <AuthField kind="password" placeholder="Mot de passe" v-model={password.value} disabled={props.isBusy} />
        </label>

        <button type="submit" class="primary-button wide-button" disabled={props.isBusy}>
          {props.isBusy ? "Connexion..." : "Se connecter"}
        </button>
      </AuthForm>

      {props.error ? <p role="alert" class="notice error">{props.error}</p> : null}
    </section>
    );
  },
});
