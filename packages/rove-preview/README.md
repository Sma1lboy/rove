# rove-preview

Gives each `localhost` page opened over the relay an address of its own: `https://<label>.<preview domain>`. The label comes from the computer's public key and the dev server's port.

- `public/__rove/index.html` and `outer.js`: the frame Rove opens. It takes a connection only from a page that proves, with that computer's signature, that it is the relay page the computer is set to use.
- `public/__rove/sw.js`: sends the previewed page's requests through that connection. The host of these files never sees them.

Run it on this computer with `bunx --package wrangler@4 wrangler dev --local`. `bun --filter rove-harness e2e:preview-relay` walks it.

## For a relay of your own

Put your domain in `wrangler.toml`, add a proxied wildcard DNS record there, run `bun run deploy`, and pass `--relay-preview-host`. Use a domain that holds neither Rove nor the relay, and no site with a login.

## Rove's own

Rove's hosted relay uses the same files from a private S3 bucket behind CloudFront. `deploy-aws.ts` sets that up with the `aws` command's login and is safe to run again:

```sh
bun run deploy:aws --dry-run  # print every change, make none
bun run deploy:aws            # certificate, bucket, CloudFront, files; print the DNS records
bun run deploy:aws --dns      # also create the DNS records that are missing
```

The first time, run it once more after the certificate is issued: only then can CloudFront answer for the preview names. It reads the response headers from `public/_headers`, and only ever adds DNS records.
