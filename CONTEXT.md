# Document Chat

A scope selects the active document, all open document tabs, or the tabs represented by Workspace Canvas cards. An empty canvas falls back to open tabs. Welcome tabs and images have no searchable text.

A chunk is a searchable passage within one page, heading section, slide or sheet. Its citation identifies the open document session and location. A turn preserves its own numbered citations even after the reader switches scope.

Offline mode ranks passages in memory. In the OSS build, enabling a model allows local Ollama discovery. Sending a question shares only that question and retrieved passages with the selected endpoint. A saved key lives in macOS Keychain. Model access is off on launch.
