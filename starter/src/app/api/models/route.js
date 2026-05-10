import { NextResponse } from 'next/server';

/**
 * Fetch the available models for the selected provider and return a
 * normalized, sorted list of model IDs for the client UI.
 */
export async function POST(request) {
    try {
        const { provider, apiKey } = await request.json();

        if (!apiKey) {
            return NextResponse.json({ error: 'Missing API Key' }, { status: 400 });
        }

        const url = provider === 'openai'
            ? 'https://api.openai.com/v1/models'
            : 'https://api.deepseek.com/models';

        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            return NextResponse.json(
                { error: `Provider Error: ${response.statusText}` },
                { status: response.status }
            );
        }

        const data = await response.json();

        const models = (data.data || [])
            .map(m => m.id)
            .filter(id => {
                if (provider === 'openai') {
                    const lower = id.toLowerCase();
                    return lower.includes('gpt') || lower.includes('o1') || lower.includes('chatgpt');
                }
                return true;
            })
            .sort();

        return NextResponse.json({ models });
    } catch (error) {
        console.error('Models API Error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
