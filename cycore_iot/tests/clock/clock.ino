// Offline regression test for CycoreIoT and ESP32Time on an ESP32 test board.
// This sketch sets the system clock to simulate the first SNTP update.
#include <CycoreIoT.h>
#include <ESP32Time.h>
#include <sys/time.h>
#include <assert.h>

CycoreIoT iot;
ESP32Time rtc(8 * 3600);
using Part = CycoreIoT::TimePart;

void setup() {
  Serial.begin(115200);
  rtc.setTime(0UL);
  assert(!iot.timeReady());
  assert(iot.formattedTime() == "");

  // Reproduce a connection callback running before the network clock is ready.
  rtc.setTime(iot.timePart(Part::Second), iot.timePart(Part::Minute),
              iot.timePart(Part::Hour), iot.timePart(Part::Day),
              iot.timePart(Part::Month), iot.timePart(Part::Year));
  assert(rtc.getLocalEpoch() < 60);

  // SNTP writes the system clock directly, bypassing ESP32Time::setTime().
  timeval synced = {1797307200, 0};  // 2026-12-15 04:00 UTC
  settimeofday(&synced, nullptr);
  assert(iot.timeReady());
  assert(rtc.getYear() == 2026);
  assert(iot.timePart(Part::Year) == 2026);
  assert(iot.formattedTime("YYYY-MM-DD HH:mm") == "2026-12-15 12:00");
  Serial.println("Clock test passed");
}

void loop() {}
