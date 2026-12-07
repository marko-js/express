import type { AddressInfo } from "net";
import { constants, createGunzip } from "zlib";
import type { Express } from "express";
import express from "express";
import compression from "compression";
import fetch, { Response } from "node-fetch";
import markoMiddleware from "../index";
import SimpleTemplate from "./fixtures/simple.marko";
import DynamicTemplate from "./fixtures/dynamic.marko";
import GlobalsTemplate from "./fixtures/globals.marko";
import ErrorTemplate from "./fixtures/error.marko";
import AsyncTemplate from "./fixtures/async.marko";

test("Simple Template", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((_req, res) => {
        res.marko(SimpleTemplate);
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(res.headers.get("content-type")).toMatchInlineSnapshot(
    `"text/html; charset=utf-8"`
  );
  expect(res.headers.get("transfer-encoding")).toMatchInlineSnapshot(
    `"chunked"`
  );
  expect(html).toMatchInlineSnapshot(`"<div>Hello world</div>"`);
});

test("Dynamic Template", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((_req, res) => {
        res.marko(DynamicTemplate, { name: "Dylan" });
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(res.headers.get("content-type")).toMatchInlineSnapshot(
    `"text/html; charset=utf-8"`
  );
  expect(res.headers.get("transfer-encoding")).toMatchInlineSnapshot(
    `"chunked"`
  );
  expect(html).toMatchInlineSnapshot(`"<div>Hello Dylan</div>"`);
});

test("Globals Template", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((_req, res) => {
        res.locals.greeting = "Goodbye";
        res.marko(GlobalsTemplate, { $global: { name: "Michael" } });
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(res.headers.get("content-type")).toMatchInlineSnapshot(
    `"text/html; charset=utf-8"`
  );
  expect(res.headers.get("transfer-encoding")).toMatchInlineSnapshot(
    `"chunked"`
  );
  expect(html).toMatchInlineSnapshot(`"<div>Goodbye Michael</div>"`);
});

test("Error In Template", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((_req, res) => {
        res.marko(ErrorTemplate);
      })
      .use(
        (
          err: Error,
          _req: express.Request,
          res: express.Response,
          next: () => void
        ) => {
          expect(err.message).toMatchInlineSnapshot(`"fail"`);
          res.status(500).send("Something broke!");
          next();
        }
      )
  );

  expect(res.status).toMatchInlineSnapshot(`500`);
  expect(html).toMatchInlineSnapshot(`"Something broke!"`);
});

test("302 Redirect", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/error.html") {
          return res.end("Something broke!");
        }
        res.redirect("/error.html");
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(html).toMatchInlineSnapshot(`"Something broke!"`);
});

test("301 Redirect", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/error.html") {
          return res.end("Something broke!");
        }
        res.redirect(301, "/error.html");
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(html).toMatchInlineSnapshot(`"Something broke!"`);
});

test("Midstream Redirect, HTML", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/login.html") {
          return res.end("You need to login!");
        }

        const promise = new Promise((resolve) => {
          setTimeout(() => {
            res.redirect("/login.html");
            resolve("hello");
          }, 50);
        });

        res.marko(AsyncTemplate, { promise });
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(html).toMatchInlineSnapshot(`"You need to login!"`);
});

test("Midstream Redirect, HTML, nonce in res.marko $global", async () => {
  let spy;
  await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/login.html") {
          return res.end("You need to login!");
        }

        const promise = new Promise((resolve) => {
          setTimeout(() => {
            spy = jest.spyOn(res, "write");
            res.redirect("/login.html");
            resolve("hello");
          }, 50);
        });

        res.marko(AsyncTemplate, { $global: { cspNonce: "xyz" }, promise });
      })
  );

  expect(spy).toHaveBeenCalledWith(
    expect.stringContaining('<script nonce="xyz">')
  );
});

test("Midstream Redirect, HTML, nonce in res.locals", async () => {
  let spy;
  await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/login.html") {
          return res.end("You need to login!");
        }

        const promise = new Promise((resolve) => {
          setTimeout(() => {
            spy = jest.spyOn(res, "write");
            res.redirect("/login.html");
            resolve("hello");
          }, 50);
        });

        res.locals.cspNonce = "abc";
        res.marko(AsyncTemplate, { promise });
      })
  );

  expect(spy).toHaveBeenCalledWith(
    expect.stringContaining('<script nonce="abc">')
  );
});

test("Midstream Redirect, HTML, compression", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(compression())
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/login.html") {
          return res.end("You need to login!");
        }

        const promise = new Promise((resolve) => {
          setTimeout(() => {
            res.redirect("/login.html");
            resolve("hello");
          }, 50);
        });

        res.marko(AsyncTemplate, { promise });
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(html).toMatchInlineSnapshot(`"You need to login!"`);
});

test("Midstream Redirect, monkeypatched write", async () => {
  let called = false;
  const { res, html } = await fetchHtml(
    express()
      .use((_req, res, next) => {
        const write = res.write as any;
        // test that the write function is monkeypatched and has a callback
        // (mostly to hit 100% coverage)
        res.write = (data, callback) => {
          return write.call(
            res,
            data,
            callback ||
              (() => {
                called = true;
              })
          );
        };
        next();
      })
      .use(markoMiddleware())
      .use((req, res) => {
        if (req.url === "/login.html") {
          return res.end("You need to login!");
        }

        res.setHeader("Content-Type", "text/html");
        res.write("Hello ", () => {
          try {
            res.redirect("/login.html");
          } catch (e) {
            res.end((e as Error).message);
          }
        });
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(html).toMatchInlineSnapshot(`"You need to login!"`);
  expect(called).toBeTruthy();
});

test("Midstream Redirect, Error", async () => {
  const { res, html } = await fetchHtml(
    express()
      .use(markoMiddleware())
      .use((_req, res) => {
        res.write("Hello ", () => {
          try {
            res.redirect("/login.html");
          } catch (e) {
            res.end((e as Error).message);
          }
        });
      })
  );

  expect(res.status).toMatchInlineSnapshot(`200`);
  expect(html).toMatchInlineSnapshot(
    `"Hello Cannot set headers after they are sent to the client"`
  );
});

const redirectPattern = /location\.href="([^"]+)"/;

async function fetchHtml(app: Express) {
  const server = app.listen();
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    return await fetchHelper(server, "/");
  } finally {
    // Close even when the fetch fails, or the open server keeps jest running.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function fetchHelper(
  server: ReturnType<Express["listen"]>,
  path: string
): Promise<{ res: Response; html: string }> {
  // A midstream redirect closes the connection before the response ends.
  // node-fetch then destroys its own gunzip stream, dropping output it has
  // not produced yet, so decompress here and keep what arrived.
  const res = await fetch(
    `http://localhost:${(server.address() as AddressInfo).port}${path}`,
    { compress: false, headers: { "Accept-Encoding": "gzip" } }
  );
  const raw = res.body!;
  const gunzip =
    res.headers.get("Content-Encoding") === "gzip"
      ? createGunzip({ finishFlush: constants.Z_SYNC_FLUSH })
      : undefined;
  let error: Error | undefined;
  let html = "";

  await new Promise((resolve) => {
    raw.once("error", (e) => {
      error = e;
      gunzip?.end();
    });
    (gunzip ? raw.pipe(gunzip) : raw)
      .on("data", (chunk) => (html += chunk))
      .once("close", resolve);
  });

  const match = redirectPattern.exec(html);
  if (match) {
    expect(error?.message).toMatch("Premature close");
    return fetchHelper(server, match[1]);
  }

  return { res, html };
}
