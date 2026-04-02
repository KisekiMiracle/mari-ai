export const tools = {
  getCurrentDate: () => {
    const now = new Date();

    return {
      iso: now.toISOString(),
      locale: now.toLocaleString("en-US", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        minute: "2-digit",
        hour: "2-digit",
        second: "2-digit",
        timeZone: "America/Lima",
      }),
      timestamp: now.getTime(),
    };
  },
};
