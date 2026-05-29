import sys
sys.path.insert(0, r'C:\new_tdx_test\PYPlugins\user')
from tqcenter import tq

print('Initializing tq...')
tq.initialize(__file__)
print('TQ initialized')

# Test getting stock list from sector
try:
    stocks = tq.get_stock_list_in_sector('3倍量20260511')
    print(f'Sector stocks: {len(stocks)}')
    if stocks:
        print(f'First 5: {stocks[:5]}')
except Exception as e:
    print(f'Error: {e}')

# Test getting market data for one stock
try:
    data = tq.get_market_data(
        field_list=['Volume', 'Close'],
        stock_list=['000001.SZ'],
        start_time='20260510',
        end_time='20260511',
        period='1d'
    )
    print('Market data retrieved')
    vol = tq.price_df(data, 'Volume', column_names=['000001.SZ'])
    print(f'Volume data: {vol.iloc[-1].values[0] if len(vol) > 0 else "N/A"}')
except Exception as e:
    print(f'Market data error: {e}')

print('Test completed')
