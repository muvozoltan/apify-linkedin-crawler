FROM mcr.microsoft.com/powershell:7.4-ubuntu-22.04

# munkakönyvtár
WORKDIR /app

# projekt bemásolása
COPY . /app

# Apify lokális storage mappa
ENV APIFY_LOCAL_STORAGE_DIR=/apify_storage
RUN mkdir -p /apify_storage/key_value_stores/default

# entrypoint
CMD ["pwsh","-NoLogo","-NoProfile","-File","apify/main.ps1"]
