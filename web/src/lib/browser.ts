/** Full-page navigation outside the app (a download link); tests replace browser.open. */
export const browser = {
  open: (url: string): void => {
    window.location.assign(url);
  },
};
