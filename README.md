# @striderlabs/mcp-uhaul

[![MCP](https://img.shields.io/badge/MCP-Compatible-green)](https://modelcontextprotocol.io)
[![npm](https://img.shields.io/npm/v/@striderlabs/mcp-uhaul)](https://www.npmjs.com/package/@striderlabs/mcp-uhaul)

MCP server connector for U-Haul. Enable AI agents to search trucks, get pricing, make reservations, browse moving supplies, and find storage units.

## Installation

```bash
npx @striderlabs/mcp-uhaul
```

## Configuration

```bash
export UHAUL_EMAIL="your-email@example.com"  # optional, for account features
export UHAUL_PASSWORD="your-password"
export UHAUL_HEADLESS="true"
```

## Tools

| Tool | Description |
|------|-------------|
| `search_locations` | Search U-Haul locations by city, address, or zip |
| `get_truck_availability` | Check available trucks for rental |
| `get_pricing` | Get pricing for a specific truck size and route |
| `make_reservation` | Reserve a U-Haul truck |
| `modify_reservation` | Modify an existing reservation |
| `cancel_reservation` | Cancel a reservation |
| `get_moving_supplies` | Browse moving supplies |
| `get_storage_units` | Search for self-storage units |

## Usage with Claude Desktop

```json
{
  "mcpServers": {
    "uhaul": {
      "command": "npx",
      "args": ["@striderlabs/mcp-uhaul"]
    }
  }
}
```

## License

MIT
