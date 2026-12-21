(function() {
        try {
          var language = localStorage.getItem('balaghat_app_language_v2');
          if (language !== 'en' && language !== 'ar') language = 'ar';
          document.documentElement.lang = language;
          document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
          var appTitle = language === 'en' ? 'Follow-Up System' : 'نظام المتابعة';
          var appDescription = language === 'en'
            ? 'Follow-Up System — manage daily reports and data, and export Excel and PDF reports.'
            : 'نظام المتابعة — إدارة ومتابعة التقارير والبيانات اليومية وإصدار تقارير Excel وPDF.';
          document.title = appTitle;
          var descriptionMeta = document.querySelector('meta[name="description"]');
          var openGraphTitle = document.querySelector('meta[property="og:title"]');
          var openGraphDescription = document.querySelector('meta[property="og:description"]');
          if (descriptionMeta) descriptionMeta.setAttribute('content', appDescription);
          if (openGraphTitle) openGraphTitle.setAttribute('content', appTitle);
          if (openGraphDescription) openGraphDescription.setAttribute('content', appDescription);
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
