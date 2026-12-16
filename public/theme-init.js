(function() {
        try {
          var appearanceRaw = localStorage.getItem('balaghat_appearance_v2');
          var appearance = appearanceRaw ? JSON.parse(appearanceRaw) : null;
          var pref = localStorage.getItem('balaghat_theme_preference_v2');
          var isDark = false;
          if (appearance && typeof appearance.preset === 'string') {
            isDark = appearance.preset !== 'light-glass';
          } else if (pref === 'dark') {
            isDark = true;
          } else if (pref === 'light') {
            isDark = false;
          } else {
            isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
          }
          if (isDark) {
            document.documentElement.classList.add('dark');
          } else {
            document.documentElement.classList.remove('dark');
          }
          if (appearance && appearance.accentColor) {
            document.documentElement.style.setProperty('--app-accent', appearance.accentColor);
          }
        } catch (e) {}
      })();
