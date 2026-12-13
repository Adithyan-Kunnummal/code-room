.PHONY: dev down runtimes install test logs

# Languages offered in the picker (server/src/languages.ts) and their Piston versions.
RUNTIMES = node=20.11.1 typescript=5.0.3 python=3.12.0 gcc=10.2.0 java=15.0.2 go=1.16.2 rust=1.68.2 ruby=3.0.1

## One command for local development: database, server + Piston, client.
dev:
	supabase start
	docker compose up -d --build
	cd client && npm install && npm run dev

down:
	docker compose down
	supabase stop

## Install language runtimes into the Piston volume (needs internet; run once).
runtimes:
	docker compose stop piston
	docker compose --profile setup up -d piston-setup
	@sleep 5
	@for rt in $(RUNTIMES); do \
		lang=$${rt%%=*}; ver=$${rt#*=}; echo "installing $$lang $$ver"; \
		docker run --rm --network coderoom_setup curlimages/curl:8.11.1 -sf -X POST \
			http://piston-setup:2000/api/v2/packages -H 'content-type: application/json' \
			-d "{\"language\":\"$$lang\",\"version\":\"$$ver\"}" || echo "  failed: $$lang"; \
	done
	docker compose --profile setup rm -sf piston-setup
	docker compose start piston

install:
	cd server && npm install
	cd client && npm install

test:
	cd server && npm test
	cd client && npm test

logs:
	docker compose logs -f server
