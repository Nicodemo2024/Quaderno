/* Impostazioni di Quaderno.
   clientId: l'"ID applicazione (client)" che Microsoft ti dà quando registri l'app
   (vedi LEGGIMI.md, passi 2 e 3). Non è un segreto: può stare in un file pubblico.
   Dopo averlo cambiato, ricostruisci l'exe (exe\build.ps1) e ricarica questo file su GitHub. */
window.QUADERNO_CONFIG = {
  clientId: "b2867286-cd78-40b2-83be-276656b1ad04",
  // "common" accetta account Microsoft personali (Outlook, Hotmail, Live) e di lavoro o scuola.
  authority: "https://login.microsoftonline.com/common",
  // Facoltativo: l'"ID client" OAuth di Google (finisce con .apps.googleusercontent.com), per vedere
  // Google Calendar e salvare i backup su Google Drive. Come ottenerlo: LEGGIMI.md, sezione "Google".
  // Anche questo non è un segreto. Lascialo vuoto ("") se non usi Google.
  googleClientId: "706755811778-fg72sjq9meh1j25uh07gfrccj9do705c.apps.googleusercontent.com",
};
