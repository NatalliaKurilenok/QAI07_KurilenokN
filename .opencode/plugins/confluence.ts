import { Plugin } from "@opencode/plugin"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

// Файл с доступами вне проекта: { "url": "...", "email": "...", "token": "..." }
const SECRETS_FILE = join(homedir(), ".secrets", "confluence.json")

async function readSecretsFile(): Promise<{ url?: string; email?: string; token?: string }> {
    try {
        const raw = await readFile(SECRETS_FILE, "utf8")
        return JSON.parse(raw)
    } catch {
        return {}
    }
}

async function confluenceEnv() {
    const file = await readSecretsFile()
    const baseUrl = (process.env.CONFLUENCE_URL ?? file.url)?.replace(/\/+$/, "")
    const email = process.env.CONFLUENCE_EMAIL ?? file.email
    const token = process.env.CONFLUENCE_API_TOKEN ?? file.token

    if (!baseUrl || !email || !token) {
        throw new Error(
            `Не заданы доступы Confluence: переменные окружения CONFLUENCE_URL, CONFLUENCE_EMAIL, CONFLUENCE_API_TOKEN или файл ${SECRETS_FILE}`
        )
    }

    return {
        baseUrl,
        auth: Buffer.from(`${email}:${token}`).toString("base64")
    }
}

export default Plugin.define({
    id: "confluence",

    async setup(ctx) {
        await ctx.tool.transform((editor) => {
            editor.add({
                name: "confluence_get_page",
                description: "Получить страницу Confluence по pageId",
                input: {
                    type: "object",
                    properties: {
                        pageId: { type: "string", minLength: 1 }
                    },
                    required: ["pageId"],
                    additionalProperties: false
                },
                options: { codemode: true },
                execute: async (input, context) => {
                    const { pageId } = input as { pageId: string }
                    const { baseUrl, auth } = await confluenceEnv()

                    const response = await fetch(
                        `${baseUrl}/wiki/api/v2/pages/${encodeURIComponent(pageId)}?body-format=storage`,
                        {
                            method: "GET",
                            headers: {
                                Authorization: `Basic ${auth}`,
                                Accept: "application/json"
                            },
                            signal: context.signal
                        }
                    )

                    if (!response.ok) {
                        throw new Error(
                            `Confluence API error: ${response.status} ${response.statusText}`
                        )
                    }

                    return { content: JSON.stringify(await response.json()) }
                }
            })
        })
    }
})
