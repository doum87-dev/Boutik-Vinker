// Applique le thème (clair/sombre) avant l'affichage, pour éviter un flash blanc en mode sombre.
// Fichier externe : la politique de sécurité (Content-Security-Policy) interdit les scripts écrits dans la page.
try {
  var choice = localStorage.getItem("boutik-theme");
  var dark = choice === "dark" || (choice !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
} catch (error) {}

// Logo de la boutique : affiché dès l'ouverture, avant même que l'application ait lu sa base.
try {
  var logo = localStorage.getItem("boutik-logo");
  if (logo) {
    document.addEventListener("DOMContentLoaded", function () {
      var boot = document.querySelector(".boot");
      if (!boot) return;
      var img = document.createElement("img");
      img.className = "boot-logo";
      img.alt = "";
      img.src = logo;
      boot.insertBefore(img, boot.firstChild);
    });
  }
} catch (error) {}
