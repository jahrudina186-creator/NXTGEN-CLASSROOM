#!/bin/bash
cd "$(dirname "$0")"
chmod +x start-backend.command start-frontend.command
osascript -e 'tell application "Terminal" to do script "cd '"$(pwd)"' && ./start-backend.command"'
sleep 2
osascript -e 'tell application "Terminal" to do script "cd '"$(pwd)"' && ./start-frontend.command"'
